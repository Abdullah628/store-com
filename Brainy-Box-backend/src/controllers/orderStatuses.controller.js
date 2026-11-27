import { asyncHandler } from '../middleware/asyncHandler.js';
import { OrderStatus } from '../models/orderStatus.model.js';
import { PortalOrderStatus } from '../models/portalOrderStatus.model.js';
import { invalidate } from '../utils/cache.js';
import { updateOrderDbFirst } from '../services/writeback/orderWrite.service.js';
import { logger } from '../utils/logger.js';

const WC_STATUSES = new Set([
  'pending',
  'processing',
  'on-hold',
  'completed',
  'cancelled',
  'refunded',
  'failed',
]);
function pickMapsToWcStatus(v) {
  if (v === '' || v == null) return '';
  return WC_STATUSES.has(v) ? v : '';
}

const ALLOWED_COLORS = new Set([
  'slate',
  'gray',
  'sky',
  'blue',
  'indigo',
  'violet',
  'fuchsia',
  'rose',
  'red',
  'amber',
  'yellow',
  'lime',
  'emerald',
  'teal',
  'cyan',
]);

function pickColor(c) {
  return ALLOWED_COLORS.has(c) ? c : 'slate';
}

export const listOrderStatuses = asyncHandler(async (req, res) => {
  const items = await OrderStatus.find({
    companyId: req.company._id,
  }).sort({ sortOrder: 1, createdAt: 1 });
  res.json({ count: items.length, items });
});

export const createOrderStatus = asyncHandler(async (req, res) => {
  const { name, color, sortOrder, isDefault, mapsToWcStatus } = req.body || {};
  if (!name || !name.trim()) {
    return res.status(400).json({ error: 'name is required' });
  }
  // Auto-place at the end if no sortOrder provided.
  const maxRow = await OrderStatus.findOne({ companyId: req.company._id })
    .sort({ sortOrder: -1 })
    .select('sortOrder');
  const created = await OrderStatus.create({
    companyId: req.company._id,
    name: name.trim(),
    color: pickColor(color),
    sortOrder:
      typeof sortOrder === 'number'
        ? sortOrder
        : (maxRow?.sortOrder ?? -1) + 1,
    isDefault: !!isDefault,
    mapsToWcStatus: pickMapsToWcStatus(mapsToWcStatus),
  });
  if (created.isDefault) {
    await OrderStatus.updateMany(
      { companyId: req.company._id, _id: { $ne: created._id } },
      { $set: { isDefault: false } },
    );
  }
  await invalidate('orders:');
  res.status(201).json(created);
});

export const updateOrderStatus = asyncHandler(async (req, res) => {
  const updates = {};
  if (req.body.name !== undefined) updates.name = String(req.body.name).trim();
  if (req.body.color !== undefined) updates.color = pickColor(req.body.color);
  if (req.body.sortOrder !== undefined) {
    updates.sortOrder = Number(req.body.sortOrder);
  }
  if (req.body.isDefault !== undefined) updates.isDefault = !!req.body.isDefault;
  if (req.body.mapsToWcStatus !== undefined) {
    updates.mapsToWcStatus = pickMapsToWcStatus(req.body.mapsToWcStatus);
  }
  const updated = await OrderStatus.findOneAndUpdate(
    { _id: req.params.id, companyId: req.company._id },
    updates,
    { new: true },
  );
  if (!updated) return res.status(404).json({ error: 'Not found' });
  if (updates.isDefault) {
    await OrderStatus.updateMany(
      { companyId: req.company._id, _id: { $ne: updated._id } },
      { $set: { isDefault: false } },
    );
  }
  await invalidate('orders:');
  res.json(updated);
});

export const deleteOrderStatus = asyncHandler(async (req, res) => {
  const status = await OrderStatus.findOne({
    _id: req.params.id,
    companyId: req.company._id,
  });
  if (!status) return res.status(404).json({ error: 'Not found' });

  // Refuse if any orders are currently using it — caller has to reassign
  // first, otherwise we'd leave dangling references.
  const usage = await PortalOrderStatus.countDocuments({
    companyId: req.company._id,
    statusId: status._id,
  });
  if (usage > 0) {
    return res.status(409).json({
      error: `Cannot delete — ${usage} order${usage === 1 ? '' : 's'} currently use this status. Reassign them first.`,
      usage,
    });
  }
  await status.deleteOne();
  await invalidate('orders:');
  res.json({ ok: true });
});

// Bulk reorder via array of status ids in display order.
export const reorderOrderStatuses = asyncHandler(async (req, res) => {
  const ids = Array.isArray(req.body?.ids) ? req.body.ids : null;
  if (!ids) return res.status(400).json({ error: 'ids[] required' });
  const ops = ids.map((id, i) => ({
    updateOne: {
      filter: { _id: id, companyId: req.company._id },
      update: { $set: { sortOrder: i } },
    },
  }));
  if (ops.length) await OrderStatus.bulkWrite(ops);
  await invalidate('orders:');
  res.json({ ok: true });
});

// ─── Per-order status assignment ───────────────────────────────────────

export const setOrderPortalStatus = asyncHandler(async (req, res) => {
  const orderId = Number(req.params.orderId);
  const { statusId } = req.body || {};
  if (!statusId) return res.status(400).json({ error: 'statusId required' });

  const status = await OrderStatus.findOne({
    _id: statusId,
    companyId: req.company._id,
  });
  if (!status) {
    return res.status(404).json({ error: 'Status not found in this company' });
  }

  const existing = await PortalOrderStatus.findOne({
    companyId: req.company._id,
    orderId,
  });
  let changed = false;
  if (existing) {
    if (String(existing.statusId) !== String(status._id)) {
      existing.history.push({
        statusId: existing.statusId,
        at: new Date(),
        by: req.user?._id || null,
      });
      existing.statusId = status._id;
      existing.updatedBy = req.user?._id || null;
      await existing.save();
      changed = true;
    }
  }
  const created = existing
    ? existing
    : await PortalOrderStatus.create({
        companyId: req.company._id,
        orderId,
        statusId: status._id,
        updatedBy: req.user?._id || null,
        history: [],
      });
  if (!existing) changed = true;

  // This custom status is mapped to a real WooCommerce lifecycle stage
  // (e.g. "Packed" -> processing) — drive the SAME status update the WC
  // status dropdown would, through the same updateOrderDbFirst path, so
  // stock decrement/restore + the product movement-history log fire
  // exactly like they do for a direct WC status change. Only when the
  // portal status actually changed (not a no-op re-pick of the current
  // one) and the mapping is set. Best-effort — never blocks the portal
  // status save on a stock-side failure.
  if (changed && status.mapsToWcStatus) {
    try {
      await updateOrderDbFirst(
        orderId,
        { status: status.mapsToWcStatus },
        { source: 'portal-status-map' },
      );
    } catch (err) {
      logger.warn(
        `[orderStatuses] WC status map failed for order ${orderId} -> ${status.mapsToWcStatus}: ${err.message}`,
      );
    }
  }

  await invalidate('orders:');
  res.status(existing ? 200 : 201).json(created);
});

export const clearOrderPortalStatus = asyncHandler(async (req, res) => {
  const orderId = Number(req.params.orderId);
  await PortalOrderStatus.deleteOne({
    companyId: req.company._id,
    orderId,
  });
  await invalidate('orders:');
  res.json({ ok: true });
});
