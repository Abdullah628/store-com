// Pathao bills delivery as ONE invoice total for a period, so a per-day chart
// has no figure to read. This shares that total out across the chart's days
// (or months) in proportion to how much was dispatched on each — a busy day
// carries more of it than a quiet one, and the shares always add back up to
// exactly `total`. Pure: no I/O, no dates read from the clock.

/**
 * @param {object}   args
 * @param {number}   args.total          the invoice total to share out
 * @param {object[]} args.consignments   Pathao parcels (`created_at`, fees…)
 * @param {Map}      args.fallbackWeights bucket key → weight (order counts),
 *                                        used when no parcel has a usable date
 * @param {(d) => string} args.bucketFn  date → bucket key ('YYYY-MM-DD' / 'YYYY-MM')
 * @param {string|null} args.startKey    first bucket key inside the range
 * @param {string|null} args.endKey      last bucket key inside the range
 * @returns {Map<string, number>} bucket key → share of `total`
 */
export function allocateDeliveryCost({
  total,
  consignments = [],
  fallbackWeights = new Map(),
  bucketFn,
  startKey = null,
  endKey = null,
}) {
  const shares = new Map();
  if (!(total > 0)) return shares;

  const weights = new Map();
  for (const c of consignments) {
    const at = c.created_at || c.order_created_at;
    // A parcel with no usable date just doesn't get a say in the split — it
    // must never take the whole dashboard down.
    if (!at || Number.isNaN(new Date(at).getTime())) continue;
    const key = bucketFn(at);
    if ((startKey && key < startKey) || (endKey && key > endKey)) continue;
    // Each parcel counts for what Pathao charged on it; one with no fee on
    // record still counts as a parcel that went out.
    const fee = Number(c.total_fee) || (Number(c.delivery_fee) || 0) + (Number(c.cod_fee) || 0);
    weights.set(key, (weights.get(key) || 0) + (fee > 0 ? fee : 1));
  }

  const use = weights.size > 0 ? weights : fallbackWeights;
  let totalWeight = 0;
  for (const w of use.values()) totalWeight += w;
  if (!(totalWeight > 0)) return shares;

  for (const [key, w] of use) shares.set(key, (total * w) / totalWeight);
  return shares;
}
