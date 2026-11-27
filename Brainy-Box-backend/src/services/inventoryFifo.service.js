import { CostLot } from '../models/costLot.model.js';

// Per-product FIFO inventory snapshot.
//
// Pulls every CostLot for the company, groups by productId (variations
// roll up at the product level), then for each product:
//   1. Sums all lot quantities ever received.
//   2. Treats Woo's live `stock_quantity` as ground truth for what's
//      still on the shelf.
//   3. Computes `lifetimeSold = max(0, lotSum − currentStock)`.
//   4. Walks lots oldest-first, depleting `lifetimeSold` units from
//      the front of the queue.
//   5. Sums `remaining × cost` across the leftover lots to produce
//      `stockValue`. `averageCost = stockValue / currentStock` is the
//      weighted-average buying price of every unit on hand right now.
//
// Worked example (matches the operator's intuition):
//   Lot 1: 5 @ ৳10  (received first)
//   Lot 2: 5 @ ৳12  (received later)
//   Sell 2 units. currentStock = 8.
//   lifetimeSold = 10 − 8 = 2  → deplete from Lot 1.
//   Lot 1 remaining: 3  → 3 × ৳10 = ৳30
//   Lot 2 remaining: 5  → 5 × ৳12 = ৳60
//   stockValue = ৳90
//   averageCost = 90 / 8 = ৳11.25
//
// Returns: Map<productId, {
//   productId,
//   currentStock,
//   lotSum,
//   lifetimeSold,
//   remainingLots: [{ lotId, cost, remaining, receivedAt, batchId }],
//   stockValue,
//   averageCost,
// }>
export async function computeFifoStockByProduct({ companyId, products }) {
  if (!companyId) throw new Error('computeFifoStockByProduct requires companyId');

  const lots = await CostLot.find({ companyId }).sort({
    receivedAt: 1,
    createdAt: 1,
  });

  const productById = new Map((products || []).map((p) => [p.id, p]));
  const lotsByProduct = new Map();
  for (const lot of lots) {
    if (!lotsByProduct.has(lot.productId)) {
      lotsByProduct.set(lot.productId, []);
    }
    lotsByProduct.get(lot.productId).push(lot);
  }

  const result = new Map();
  for (const [productId, productLots] of lotsByProduct.entries()) {
    const product = productById.get(productId);
    // Skip products that have been deleted from Woo since their last lot.
    if (!product) continue;

    const currentStock =
      typeof product.stock_quantity === 'number'
        ? Math.max(0, product.stock_quantity)
        : 0;
    const lotSum = productLots.reduce(
      (s, l) => s + (Number(l.quantity) || 0),
      0,
    );
    let toDeplete = Math.max(0, lotSum - currentStock);

    const remainingLots = [];
    let stockValue = 0;
    for (const lot of productLots) {
      const qty = Number(lot.quantity) || 0;
      const cost = Number(lot.cost) || 0;
      const consumed = Math.min(qty, toDeplete);
      const remaining = qty - consumed;
      toDeplete -= consumed;
      if (remaining > 0) {
        remainingLots.push({
          lotId: String(lot._id),
          cost,
          remaining,
          receivedAt: lot.receivedAt,
          batchId: lot.batchId || null,
        });
        stockValue += remaining * cost;
      }
    }

    result.set(productId, {
      productId,
      currentStock,
      lotSum,
      lifetimeSold: Math.max(0, lotSum - currentStock),
      remainingLots,
      stockValue: +stockValue.toFixed(2),
      averageCost:
        currentStock > 0 ? +(stockValue / currentStock).toFixed(2) : 0,
    });
  }

  return result;
}
