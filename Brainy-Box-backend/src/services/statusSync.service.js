import pLimit from 'p-limit';
import { fetchAllOrders } from './woo.service.js';
import { updateOrderDbFirst } from './writeback/orderWrite.service.js';
import { fetchAllMerchantOrders } from './pathao.service.js';
import { fetchStatusByConsignmentId } from './steadfast.service.js';
import { getActiveCompany, runWithTenant } from '../utils/tenantContext.js';
import { invalidate } from '../utils/cache.js';
import { logger } from '../utils/logger.js';

// Pathao `order_status` → WooCommerce status. Only mappings that move the
// order to a different state are listed; everything else leaves WC alone
// (orders default to `processing` and stay there until they reach a terminal
// Pathao state).
export const PATHAO_TO_WC_STATUS = {
  Delivered: 'completed',
  Delivery: 'completed',
  'Partial Delivery': 'completed',
  'Pickup Cancel': 'cancelled',
  Returned: 'cancelled',
  'Returned To Merchant': 'cancelled',
  'Return To Merchant': 'cancelled',
  'Returned To Inventory': 'cancelled',
  'Paid Return': 'refunded',
  'Pickup On Hold': 'on-hold',
  'On Hold': 'on-hold',
  'Reattempt Requested': 'on-hold',
};

// Steadfast `delivery_status` → WooCommerce status. Sourced from Steadfast's
// official API docs (11 possible values, no others exist). delivered /
// partial_delivered / cancelled are documented as final ("balance
// added"/"balance updated"); the four `*_approval_pending` variants and
// `pending`/`unknown` are left unmapped (no-op) since the merchant hasn't
// confirmed an outcome yet — flipping WC status early would be premature.
export const STEADFAST_TO_WC_STATUS = {
  delivered: 'completed',
  partial_delivered: 'completed',
  cancelled: 'cancelled',
  hold: 'on-hold',
  in_review: 'on-hold',
};

// Sourced from the official doc as "contact support" states — log these
// distinctly so a stuck Steadfast order is discoverable.
const STEADFAST_UNKNOWN_STATUSES = new Set(['unknown', 'unknown_approval_pending']);

/**
 * Pathao pass — matches Woo/mirror orders against Pathao's merchant-order
 * list by merchant_order_id (with number/localId fallbacks for orders
 * shipped before the numeric-id fix), builds the desired-status update
 * list. Unchanged from the original single-courier implementation, just
 * extracted into its own function.
 */
async function syncPathaoPass(orders, { fromDate, toDate }) {
  const pathao = await fetchAllMerchantOrders({ fromDate, toDate, live: true }).catch((e) => {
    logger.warn(`[sync] pathao orders fetch failed: ${e.message}`);
    return { data: [] };
  });

  const pathaoMap = new Map();
  for (const p of pathao?.data || []) {
    if (p.merchant_order_id) pathaoMap.set(String(p.merchant_order_id), p);
  }

  const updates = [];
  let alreadyMatched = 0;
  for (const o of orders) {
    // Match on the order's numeric id first (the canonical scheme — a
    // WC id when connected, the localWcId hash for a standalone order).
    // Fall back to `number`/`localId` (e.g. "L14019") for orders shipped
    // BEFORE the ship-order fix started stamping the numeric hash into
    // Pathao's merchant_order_id — those consignments still carry the
    // old string id, so without this fallback their delivered/cancelled
    // status would never match back to the order.
    const p =
      pathaoMap.get(String(o.id)) ||
      (o.number && pathaoMap.get(String(o.number))) ||
      (o.localId && pathaoMap.get(String(o.localId)));
    if (!p) continue;
    const desired = PATHAO_TO_WC_STATUS[p.order_status];
    if (!desired) continue; // no mapping → don't touch WC
    if (desired === o.status) {
      alreadyMatched += 1;
      continue;
    }
    updates.push({
      orderId: o.id,
      provider: 'pathao',
      phone: o.billing?.phone || '',
      from: o.status,
      to: desired,
      courierStatus: p.order_status,
      consignmentId: p.order_consignment_id,
    });
  }
  return { updates, matched: pathaoMap.size, alreadyMatched };
}

/**
 * Steadfast pass — no bulk/list status endpoint exists (confirmed from the
 * official API docs: only per-consignment status_by_cid/status_by_invoice/
 * status_by_trackingcode lookups), so this polls each order that has a
 * Steadfast consignment individually. N+1 calls instead of Pathao's one
 * list call — acceptable at current scale, and Steadfast's own status
 * updates only refresh roughly every 5 minutes per the docs anyway.
 */
async function syncSteadfastPass(orders) {
  const candidates = orders.filter(
    (o) => o._courier?.provider === 'steadfast' && o._courier?.consignmentId,
  );
  const updates = [];
  let alreadyMatched = 0;
  if (!candidates.length) return { updates, matched: 0, alreadyMatched };

  const limit = pLimit(5);
  await Promise.all(
    candidates.map((o) =>
      limit(async () => {
        try {
          const s = await fetchStatusByConsignmentId(o._courier.consignmentId);
          const deliveryStatus = s?.delivery_status;
          if (STEADFAST_UNKNOWN_STATUSES.has(deliveryStatus)) {
            logger.warn(
              `[sync] steadfast consignment ${o._courier.consignmentId} (order ${o.id}) reported "${deliveryStatus}" -- contact Steadfast support`,
            );
            return;
          }
          const desired = STEADFAST_TO_WC_STATUS[deliveryStatus];
          if (!desired) return; // no mapping → don't touch WC
          if (desired === o.status) {
            alreadyMatched += 1;
            return;
          }
          updates.push({
            orderId: o.id,
            provider: 'steadfast',
            phone: o.billing?.phone || '',
            from: o.status,
            to: desired,
            courierStatus: deliveryStatus,
            consignmentId: o._courier.consignmentId,
          });
        } catch (e) {
          logger.warn(
            `[sync] steadfast status lookup failed for consignment ${o._courier.consignmentId}: ${e.message}`,
          );
        }
      }),
    ),
  );
  return { updates, matched: candidates.length, alreadyMatched };
}

/**
 * Sync order statuses to match their courier (Pathao / Steadfast)
 * counterparts. Runs a pass per courier the active company actually has
 * configured, so a Pathao-only company sees zero behavior change.
 *
 * Woo-connected: pushes the desired status to WooCommerce (via the
 * DB-first writer below, which also updates our mirror so the portal
 * doesn't wait on the next read-sync cycle).
 *
 * Woo-disconnected (standalone): there's no WC to push to, but the order
 * status STILL needs to reflect the courier's delivery outcome — the
 * operator relies on it to know what's actually delivered/cancelled.
 * fetchAllOrders and updateOrderDbFirst both already read/write the local
 * mirror only in this mode (no live Woo call happens), so this just runs
 * the same sync against the DB instead of skipping it entirely.
 */
export async function syncStatusesForRange({ fromDate, toDate } = {}) {
  const orders = await fetchAllOrders({ startDate: fromDate, endDate: toDate }).catch((e) => {
    logger.warn(`[sync] woo orders fetch failed: ${e.message}`);
    return [];
  });

  const company = getActiveCompany();
  const hasPathao = !!(company?.pathaoClientId && company?.pathaoClientSecret);
  const hasSteadfast = !!(company?.steadfastApiKey && company?.steadfastSecretKey);

  const [pathaoResult, steadfastResult] = await Promise.all([
    hasPathao
      ? syncPathaoPass(orders, { fromDate, toDate })
      : Promise.resolve({ updates: [], matched: 0, alreadyMatched: 0 }),
    hasSteadfast
      ? syncSteadfastPass(orders)
      : Promise.resolve({ updates: [], matched: 0, alreadyMatched: 0 }),
  ]);

  const updates = [...pathaoResult.updates, ...steadfastResult.updates];
  const alreadyMatched = pathaoResult.alreadyMatched + steadfastResult.alreadyMatched;
  const matchedToCourier = pathaoResult.matched + steadfastResult.matched;

  // Be polite to WC — small concurrency. The stock-side effect (restoring
  // shipped inventory when a courier's status resolves to cancelled /
  // refunded / failed, or decrementing on a jump straight to completed) is
  // handled centrally inside updateOrderDbFirst itself — see
  // stockManagement.service.js#applyStockForOrderStatusChange — so this
  // loop only needs to push the status change through.
  const limit = pLimit(3);
  const results = await Promise.all(
    updates.map((u) =>
      limit(async () => {
        try {
          // DB-first: writes MirrorOrder (which the portal's order list
          // reads from post-mirror-cutover) and pushes to Woo, re-hydrating
          // the mirror from Woo's authoritative response. A raw woo.service
          // updateOrder() call here would flip Woo's status but leave the
          // mirror stale until the next scheduled read-sync — the operator
          // would see the old status on the order row despite Woo being
          // correct.
          await updateOrderDbFirst(
            u.orderId,
            { status: u.to },
            { source: `${u.provider}-status-sync` },
          );
        } catch (e) {
          return { ...u, ok: false, error: e.message };
        }
        return { ...u, ok: true };
      }),
    ),
  );

  const succeeded = results.filter((r) => r.ok).length;
  const failed = results.filter((r) => !r.ok).length;
  if (succeeded || failed) {
    logger.info(
      `[sync] ${succeeded} updated, ${failed} failed, ${alreadyMatched} already matched`,
    );
  }
  return {
    total: orders.length,
    matchedToCourier,
    alreadyMatched,
    updateAttempts: updates.length,
    succeeded,
    failed,
    details: results,
  };
}

// Rolling window the "sync recent orders" helpers scan — older orders are
// terminal by then, so there's no need to re-check their Pathao status.
const RECENT_SCAN_WINDOW_DAYS = 30;

function isoDay(d) {
  return d.toISOString().slice(0, 10);
}

/**
 * Sync the last RECENT_SCAN_WINDOW_DAYS of orders for the CURRENTLY ACTIVE
 * tenant (caller must already be inside runWithTenant / a tenant-scoped
 * request). Invalidates the orders/dashboard caches when anything actually
 * changed, so the next read reflects the new status immediately. Shared by
 * the cron job and the on-page-load trigger below so both run the exact
 * same logic.
 */
export async function syncRecentStatusesForActiveTenant() {
  const toDate = new Date();
  const fromDate = new Date(toDate.getTime() - RECENT_SCAN_WINDOW_DAYS * 86_400_000);
  const out = await syncStatusesForRange({
    fromDate: isoDay(fromDate),
    toDate: isoDay(toDate),
  });
  if (out.succeeded > 0) {
    await Promise.all([invalidate('orders:'), invalidate('dashboard:')]);
  }
  return out;
}

// Per-company in-flight guard so opening Dashboard + Orders (or several
// browser tabs) at the same moment doesn't fire overlapping Pathao syncs
// for the same tenant — the second call just waits on the first's promise.
const inFlight = new Map();

/**
 * Fire-and-forget trigger for page loads (Dashboard, Orders, anywhere else
 * that wants "always fresh" without blocking the response). Captures the
 * company BEFORE the setImmediate boundary and re-enters runWithTenant
 * inside it — AsyncLocalStorage context does not survive setImmediate on
 * its own, so `getActiveCompany()`/`requireActiveCompanyId()` deeper in
 * the sync would otherwise resolve to nothing and throw.
 */
export function triggerBackgroundStatusSync(company) {
  if (!company?._id) return;
  const key = String(company._id);
  if (inFlight.has(key)) return; // already syncing this tenant — don't pile on
  const run = new Promise((resolve) => {
    setImmediate(async () => {
      try {
        const out = await runWithTenant(
          { company, companyId: key },
          syncRecentStatusesForActiveTenant,
        );
        if (out.succeeded > 0 || out.failed > 0) {
          logger.info(
            `[statusSync][${company.slug}] background sync · ${out.succeeded} updated · ${out.failed} failed`,
          );
        }
      } catch (e) {
        logger.warn(`[statusSync][${company.slug}] background sync failed: ${e.message}`);
      } finally {
        inFlight.delete(key);
        resolve();
      }
    });
  });
  inFlight.set(key, run);
}
