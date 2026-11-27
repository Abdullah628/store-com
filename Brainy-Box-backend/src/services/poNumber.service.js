import { PurchaseOrder } from '../models/purchaseOrder.model.js';

// Returns the next PO number for the given company in the form `PO-YYYY-NNNN`.
// Counter resets every year. Pads to 4 digits; rolls to 5+ if needed.
// Atomicity: we read the highest existing number for the year and add 1.
// In high-concurrency environments swap this for an Mongo `findOneAndUpdate`
// counter doc, but for a single-shop use case sequential reads are fine.
export async function nextPoNumber(companyId) {
  const year = new Date().getUTCFullYear();
  const prefix = `PO-${year}-`;

  const last = await PurchaseOrder.findOne({
    companyId,
    poNumber: { $regex: `^${prefix}` },
  })
    .sort({ poNumber: -1 })
    .select('poNumber')
    .lean();

  let next = 1;
  if (last?.poNumber) {
    const tail = last.poNumber.slice(prefix.length);
    const n = parseInt(tail, 10);
    if (Number.isFinite(n)) next = n + 1;
  }
  const padded = String(next).padStart(4, '0');
  return `${prefix}${padded}`;
}
