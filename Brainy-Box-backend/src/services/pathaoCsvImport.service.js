import pLimit from 'p-limit';
import { parseCsv } from '../utils/csv.js';
import {
  fetchAllOrders,
  updateOrder,
} from './woo.service.js';
import { PATHAO_TO_WC_STATUS } from './statusSync.service.js';
import { invalidate } from '../utils/cache.js';
import { logger } from '../utils/logger.js';

// Strip Pathao's CSV merchant_order_id quoting. Values arrive looking
// like `""12876""` or `"N/A"` after the CSV parser's single decode pass
// — we want the plain string.
function unwrapId(raw) {
  if (raw == null) return '';
  let s = String(raw).trim();
  // Strip up to two layers of leading/trailing double quotes.
  for (let i = 0; i < 2; i++) {
    if (s.startsWith('"') && s.endsWith('"') && s.length >= 2) {
      s = s.slice(1, -1).trim();
    }
  }
  return s;
}

// Pathao consignment-id prefix → direction. We import status from the
// FORWARD shipment only (DB-prefix). RE/EB/RB rows are exchanges and
// return shipments that ride on the original order's merchant_order_id
// but whose status describes the return leg, not the customer outcome.
function isForwardConsignment(consignmentId) {
  return /^DB/i.test(String(consignmentId || '').trim());
}

// "2025-12-20 11:27:05" → ms since epoch. Pathao CSV times are UTC
// (no timezone, but match merchant-panel times) — for "latest wins"
// across a single order we just need a monotonic comparator.
function parseUpdatedAt(s) {
  if (!s) return 0;
  const t = new Date(String(s).replace(' ', 'T') + 'Z').getTime();
  return Number.isFinite(t) ? t : 0;
}

function pickWcStatus(pathaoStatus) {
  if (!pathaoStatus) return null;
  const s = String(pathaoStatus).trim();
  // Exact match first (PATHAO_TO_WC_STATUS uses exact casing from the API).
  if (PATHAO_TO_WC_STATUS[s]) return PATHAO_TO_WC_STATUS[s];
  // Case-insensitive fallback — the CSV exports sometimes diverge in
  // casing from the API (e.g. "Return To Merchant" vs "return to
  // merchant"). Walk the map and compare lowercased keys.
  const lower = s.toLowerCase();
  for (const [k, v] of Object.entries(PATHAO_TO_WC_STATUS)) {
    if (k.toLowerCase() === lower) return v;
  }
  return null;
}

// Reads one of several plausible column-name variants for the same
// field. Pathao's CSV export labels drift occasionally (e.g.
// "Merchant order id" vs "Merchant Order ID") so we accept both.
function pick(row, ...keys) {
  for (const k of keys) {
    if (row[k] != null && row[k] !== '') return row[k];
  }
  return '';
}

/**
 * Import a Pathao "archived orders" CSV (the same export the operator
 * can download from merchant.pathao.com → Orders → Export) and sync
 * each row back to its matching WooCommerce order:
 *
 *   1. Parse the CSV
 *   2. Group rows by merchant_order_id; for each group, keep the LATEST
 *      forward-direction (DB-prefix) row by `Order status updated at`
 *   3. Fetch every WC order (full history, no date filter) so we can
 *      look up the target order by ID
 *   4. For each matched row:
 *      · Map Pathao `Order status` → WC status via PATHAO_TO_WC_STATUS
 *      · Build a meta_data block (consignment id / status / delivery
 *        fee / collectable / payment status) so our enrichment layer
 *        picks the values up everywhere — Orders page, drawer, dashboard
 *      · PUT the order in WC. Skip the PUT when the WC status already
 *        matches (the meta still gets written if the consignment id is
 *        missing or different).
 *
 * Returns an actionable summary so the operator can confirm the import.
 */
export async function importPathaoCsv(buffer) {
  const text = buffer.toString('utf8');
  const { rows } = parseCsv(text);

  // Bucket by merchant_order_id, keeping the latest DB-prefix row.
  // Rows with no merchant_order_id (N/A — gift / standalone returns)
  // are skipped wholesale.
  const grouped = new Map();
  let skippedNoMerchantId = 0;
  let skippedReverseLogistics = 0;
  for (const row of rows) {
    const merchantIdRaw = pick(
      row,
      'Merchant order id',
      'Merchant Order ID',
      'merchant_order_id',
    );
    const merchantId = unwrapId(merchantIdRaw);
    if (!merchantId || merchantId.toUpperCase() === 'N/A') {
      skippedNoMerchantId += 1;
      continue;
    }
    const consignmentId = String(
      pick(row, 'Order consignment id', 'consignment_id') || '',
    ).trim();
    if (!isForwardConsignment(consignmentId)) {
      // Return/exchange leg — describes the return shipment, not the
      // original order outcome. Skip so we don't overwrite the forward
      // status with "Returned To Merchant".
      skippedReverseLogistics += 1;
      continue;
    }
    const updatedAt = parseUpdatedAt(
      pick(row, 'Order status updated at', 'updated_at'),
    );
    const existing = grouped.get(merchantId);
    if (!existing || updatedAt >= existing._updatedAtMs) {
      grouped.set(merchantId, { ...row, _updatedAtMs: updatedAt, _merchantId: merchantId });
    }
  }

  // Pull every WC order once — this is the same call the dashboard
  // makes, so it should already be cached. Looking up via the cached
  // payload avoids one GET per row (which would be hundreds of round
  // trips for a typical export).
  const allOrders = await fetchAllOrders({});
  const wcById = new Map();
  for (const o of allOrders) wcById.set(String(o.id), o);

  let matched = 0;
  let updated = 0;
  let alreadyInSync = 0;
  let unmatched = 0;
  let failed = 0;
  const unmatchedIds = [];
  const failures = [];

  // WC's REST is slow per-PUT — keep concurrency low so we don't get
  // throttled or rate-limited mid-import. 3 in flight is the same
  // ceiling statusSync uses.
  const limit = pLimit(3);
  await Promise.all(
    Array.from(grouped.values()).map((row) =>
      limit(async () => {
        const merchantId = row._merchantId;
        const wcOrder = wcById.get(String(merchantId));
        if (!wcOrder) {
          unmatched += 1;
          if (unmatchedIds.length < 50) unmatchedIds.push(merchantId);
          return;
        }
        matched += 1;
        const pathaoStatus = String(
          pick(row, 'Order status', 'status') || '',
        ).trim();
        const desiredWcStatus = pickWcStatus(pathaoStatus);
        const consignmentId = String(
          pick(row, 'Order consignment id', 'consignment_id') || '',
        ).trim();
        const deliveryFee =
          pick(row, 'Delivery fee', 'delivery_fee') ||
          pick(row, 'Total fee', 'total_fee') ||
          '0';
        const collectable = pick(row, 'Collectable Amount', 'collectable_amount') || '0';
        const collected = pick(row, 'Collected amount', 'collected_amount') || '0';
        const paymentStatus = pick(row, 'Payment Status', 'payment_status') || '';

        // Build a fresh meta_data block. We REPLACE any existing copies
        // of the Pathao keys so a re-import is idempotent (running the
        // same CSV twice produces the same final state). Non-Pathao
        // meta on the order is preserved.
        const PATHAO_KEYS = new Set([
          '_pathao_consignment_id',
          'pathao_consignment_id',
          '_wc_pathao_consignment_id',
          'pathao_consignment_no',
          '_pathao_courier_id',
          'pathao_courier_id',
          'pathao_courier_no',
          '_pathao_consignment',
          '_pathao_tracking_code',
          'pathao_tracking_code',
          '_pathao_status',
          'pathao_status',
          '_pathao_courier_status',
          'pathao_courier_status',
          '_pathao_delivery_fee',
          'pathao_delivery_fee',
          '_pathao_courier_delivery_fee',
          '_pathao_collectable_amount',
          '_pathao_collected_amount',
          '_pathao_payment_status',
          '_pathao_csv_imported_at',
        ]);
        const otherMeta = (wcOrder.meta_data || []).filter(
          (m) => !PATHAO_KEYS.has(m.key),
        );
        const newMeta = [
          ...otherMeta,
          // Write the consignment id to every common key so plugins
          // we don't recognise still find it.
          { key: '_pathao_consignment_id', value: consignmentId },
          { key: 'pathao_consignment_id', value: consignmentId },
          { key: '_wc_pathao_consignment_id', value: consignmentId },
          { key: '_pathao_status', value: pathaoStatus },
          { key: 'pathao_status', value: pathaoStatus },
          { key: '_pathao_delivery_fee', value: String(deliveryFee) },
          { key: 'pathao_delivery_fee', value: String(deliveryFee) },
          { key: '_pathao_collectable_amount', value: String(collectable) },
          { key: '_pathao_collected_amount', value: String(collected) },
          { key: '_pathao_payment_status', value: paymentStatus },
          // Marker so we can tell on the order which rows came from a
          // CSV import vs the live API.
          { key: '_pathao_csv_imported_at', value: new Date().toISOString() },
        ];

        const payload = { meta_data: newMeta };
        // Only flip the WC status when (a) Pathao gave us a mapped
        // status and (b) it's different from what WC has. Otherwise
        // we just write the meta and leave the WC status alone.
        let statusChanged = false;
        if (desiredWcStatus && desiredWcStatus !== wcOrder.status) {
          payload.status = desiredWcStatus;
          statusChanged = true;
        }

        try {
          await updateOrder(wcOrder.id, payload);
          if (statusChanged) updated += 1;
          else alreadyInSync += 1;
        } catch (e) {
          failed += 1;
          if (failures.length < 20) {
            failures.push({
              orderId: wcOrder.id,
              merchantId,
              error: e.message,
            });
          }
          logger.warn(
            `[pathao-csv] order ${wcOrder.id} update failed: ${e.message}`,
          );
        }
      }),
    ),
  );

  // Bust caches so the operator sees the imported data immediately on
  // the Orders page + dashboard.
  try {
    await Promise.all([
      invalidate('orders:'),
      invalidate('dashboard:'),
      invalidate('deliveries:'),
    ]);
  } catch (e) {
    logger.warn(`[pathao-csv] cache invalidate failed: ${e.message}`);
  }

  return {
    totalRows: rows.length,
    skippedNoMerchantId,
    skippedReverseLogistics,
    uniqueOrders: grouped.size,
    matched,
    unmatched,
    unmatchedSample: unmatchedIds,
    updated,
    alreadyInSync,
    failed,
    failures,
  };
}
