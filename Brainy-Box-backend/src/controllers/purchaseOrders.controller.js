import fs from 'fs';
import path from 'path';
import { asyncHandler } from '../middleware/asyncHandler.js';
import {
  PurchaseOrder,
  PO_TRACKING_STAGES,
} from '../models/purchaseOrder.model.js';
import { Vendor } from '../models/vendor.model.js';
import { User } from '../models/user.model.js';
import { CostLot } from '../models/costLot.model.js';
import { nextPoNumber } from '../services/poNumber.service.js';
import { generateApprovalCertificate } from '../services/poCertificate.service.js';
import { fetchProduct } from '../services/woo.service.js';
import { setStockDbFirst } from '../services/writeback/stockWrite.service.js';
import { buildProductImageMap } from './orders.controller.js';
import { cacheable, invalidate } from '../utils/cache.js';
import { logger } from '../utils/logger.js';
import { writeDiff } from '../services/activityDiff.js';

const SHIPPING_METHODS = new Set(['air', 'ship', 'land', 'other']);
function sanitizeShipping(value) {
  if (!value) return null;
  return SHIPPING_METHODS.has(value) ? value : null;
}

const ALLOWED_MIME = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
  'application/pdf',
]);

function isManagerOrAbove(role) {
  return ['master', 'owner', 'manager'].includes(role);
}
// Managers were promoted to owner-equivalent — this gate now permits them
// to approve PO drafts, override locked POs, etc. Name kept for readability
// at call sites.
function isOwnerOrMaster(role) {
  return ['master', 'owner', 'manager'].includes(role);
}
// STRICT owner check — `master` and `owner` only, NOT manager. Used for
// actions where the owner-equivalent promotion shouldn't apply, such as
// "an edit by a non-owner triggers re-approval + stock reversal".
function isTrueOwner(role) {
  return ['master', 'owner'].includes(role);
}

// ── Stock + CostLot reversal helper ─────────────────────────────────
//
// Shared by deletePO and the edit-reset path. When a PO has been
// received it created CostLot rows + bumped WooCommerce product stock;
// any time the operator removes / re-opens the PO we have to back
// those out so the books stay consistent.
//
// Returns a summary the caller can echo to the toast:
//   { lotsRemoved, stockReversals: [...], stockFailures: [...] }
//
// All steps are best-effort — WC failures are logged but don't throw,
// so the calling flow (delete or edit) still completes.
async function reverseReceivedPo({ po, companyId }) {
  const lots = await CostLot.find({ companyId, sourcePoId: po._id });
  const cleanup = {
    lotsRemoved: 0,
    stockReversals: [],
    stockFailures: [],
  };

  // One WC update per product even when a PO had multiple lots for
  // the same product.
  const reverseByProduct = new Map();
  for (const lot of lots) {
    if (lot.variationId) continue; // variations weren't bumped on receive
    const pid = Number(lot.productId);
    if (!pid) continue;
    reverseByProduct.set(
      pid,
      (reverseByProduct.get(pid) || 0) + (Number(lot.quantity) || 0),
    );
  }
  for (const [productId, qty] of reverseByProduct) {
    if (qty <= 0) continue;
    try {
      const product = await fetchProduct(productId);
      const previous =
        typeof product?.stock_quantity === 'number' ? product.stock_quantity : 0;
      // Never push WC stock negative even when units have already been
      // sold from the lot between receive and the reversal.
      const next = Math.max(0, previous - qty);
      await setStockDbFirst(
        productId,
        { stock_quantity: next, stock_status: next > 0 ? 'instock' : 'outofstock' },
        { source: 'po-reversal' },
      );
      cleanup.stockReversals.push({
        productId,
        from: previous,
        to: next,
        reversed: previous - next,
      });
    } catch (e) {
      logger.warn(
        `[po-reverse] stock reverse failed for ${productId}: ${e.message}`,
      );
      cleanup.stockFailures.push({ productId, error: e.message });
    }
  }

  if (lots.length) {
    const lotIds = lots.map((l) => l._id);
    const r = await CostLot.deleteMany({ _id: { $in: lotIds }, companyId });
    cleanup.lotsRemoved = r.deletedCount || 0;
    logger.info(
      `[po-reverse] ${po.poNumber}: removed ${cleanup.lotsRemoved} CostLot(s), reversed stock on ${cleanup.stockReversals.length} product(s)`,
    );
  }
  return cleanup;
}

// Resolve a payment-status patch into the {status, amount} shape the
// PO stores. Clamps the partial amount to [0, total] so it never
// claims more than the PO is worth, and zeroes the amount when the
// status isn't `partial_paid` (defensive — keeps stale partials from
// haunting the in-transit calc if the operator flips back to
// full_paid).
function normalisePaymentStatus({ paymentStatus, partialPaidAmount, total }) {
  const allowed = new Set(['full_paid', 'partial_paid', 'not_paid']);
  const status = allowed.has(paymentStatus) ? paymentStatus : 'full_paid';
  if (status !== 'partial_paid') {
    return { paymentStatus: status, partialPaidAmount: 0 };
  }
  const raw = Number(partialPaidAmount);
  const safe =
    Number.isFinite(raw) && raw > 0
      ? Math.min(raw, Number(total) || raw)
      : 0;
  return {
    paymentStatus: status,
    partialPaidAmount: +safe.toFixed(2),
  };
}

function recalc(items, shippingCost = 0, discountAmount = 0) {
  const subtotal = items.reduce(
    (s, it) => s + Number(it.unitCost || 0) * Number(it.quantity || 0),
    0,
  );
  // Discount is clamped to the priced portion (subtotal + shipping) so
  // a typo can never produce a negative total. Persisted upstream so
  // the same clamp doesn't have to run on every read.
  const priced = subtotal + Number(shippingCost || 0);
  const discount = Math.max(
    0,
    Math.min(Number(discountAmount) || 0, priced),
  );
  const total = priced - discount;
  return { subtotal, total, discount };
}

// Allocate a PO's lump-sum shipping cost across the rows being
// received. Weight-share is used when EVERY row carries a non-zero
// weight (the more accurate allocation — heavier items absorb a
// bigger share of freight). When any row is missing weight we fall
// back to quantity-share so we never divide by zero or skew the
// total toward whichever rows happened to carry weight data.
//
//   rows: [{ item: { productWeight }, quantity }, ...]
//   totalShipping: PO-level shipping cost (number)
//
// Returns:
//   {
//     shares: number[],   // per-row allocated freight, same order as rows
//     method: 'weight' | 'quantity',
//   }
function allocateShippingShares(rows, totalShipping) {
  const out = { shares: rows.map(() => 0), method: 'quantity' };
  const ship = Number(totalShipping) || 0;
  if (ship <= 0 || rows.length === 0) return out;

  // Per-row total weight = unit weight × qty (in whatever unit Woo
  // configured — kg is the most common). If any row has weight 0
  // OR missing, fall through to qty-share.
  const weights = rows.map((r) => {
    const w = Number(r.item?.productWeight) || 0;
    return w > 0 ? w * (Number(r.quantity) || 0) : 0;
  });
  const totalWeight = weights.reduce((s, w) => s + w, 0);
  const allWeighted =
    totalWeight > 0 && weights.every((w) => w > 0);

  if (allWeighted) {
    for (let i = 0; i < rows.length; i++) {
      out.shares[i] = +((weights[i] / totalWeight) * ship).toFixed(2);
    }
    out.method = 'weight';
    return out;
  }
  // Fallback: quantity-share. Matches the original behaviour exactly
  // so POs without weight data keep working unchanged.
  const totalQty = rows.reduce((s, r) => s + (Number(r.quantity) || 0), 0);
  if (totalQty > 0) {
    for (let i = 0; i < rows.length; i++) {
      out.shares[i] = +(((Number(rows[i].quantity) || 0) / totalQty) * ship).toFixed(2);
    }
  }
  out.method = 'quantity';
  return out;
}

function normaliseItems(rawItems) {
  if (!Array.isArray(rawItems) || rawItems.length === 0) {
    throw Object.assign(new Error('At least one item is required'), {
      statusCode: 400,
    });
  }
  return rawItems.map((it) => {
    const quantity = Number(it.quantity);
    const unitCost = Number(it.unitCost);
    if (!Number.isFinite(quantity) || quantity < 1) {
      throw Object.assign(new Error('Each item needs a quantity ≥ 1'), {
        statusCode: 400,
      });
    }
    if (!Number.isFinite(unitCost) || unitCost < 0) {
      throw Object.assign(new Error('Each item needs a unit cost ≥ 0'), {
        statusCode: 400,
      });
    }
    // productWeight: stored at PO creation time. Coerce to a positive
    // number; treat 0 / missing / non-numeric as "unknown weight" so
    // the receive flow can detect missing weights on a per-PO basis
    // and fall back to qty-share allocation.
    const rawWeight = Number(it.productWeight);
    const productWeight =
      Number.isFinite(rawWeight) && rawWeight > 0 ? rawWeight : 0;
    return {
      productId: Number(it.productId),
      variationId: it.variationId ? Number(it.variationId) : null,
      productName: (it.productName || '').toString().slice(0, 240),
      productSku: (it.productSku || '').toString().slice(0, 100),
      productImage: (it.productImage || '').toString().slice(0, 1024),
      productWeight,
      quantity,
      unitCost,
      lineTotal: +(quantity * unitCost).toFixed(2),
    };
  });
}

// Overlay each line item's `productImage` with the product's CURRENT
// image. `productImage` is snapshotted once when the item is added to
// the PO (see normaliseItems above) and never refreshed after that —
// if the product's image is later changed/reuploaded, or the snapshot
// was a WordPress URL that's since gone dead (e.g. Woo disconnected),
// the stored snapshot shows a broken thumbnail forever. Same fix
// pattern as orders.controller.js's attachLineItemImages: always
// prefer the live map when we have an entry, keep the snapshot only
// as a fallback for products no longer in the catalogue.
async function attachLivePoImages(pos) {
  const imageMap = await cacheable('orders:image-map', 60, buildProductImageMap);
  for (const po of pos) {
    for (const item of po.items || []) {
      const live = imageMap[item.productId];
      if (live) item.productImage = live;
    }
  }
  return pos;
}

export const listPOs = asyncHandler(async (req, res) => {
  const q = { companyId: req.company._id };
  if (req.query.status && req.query.status !== 'all') {
    q.status = req.query.status;
  }
  if (req.query.vendorId) q.vendorId = req.query.vendorId;
  if (req.query.q) {
    const re = new RegExp(
      req.query.q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'),
      'i',
    );
    q.$or = [{ poNumber: re }, { vendorName: re }];
  }

  const docs = await PurchaseOrder.find(q)
    .sort({ createdAt: -1 })
    .populate('createdBy', 'name email')
    .populate('approvedBy', 'name email')
    .populate('rejectedBy', 'name email')
    .populate('vendorId', 'name');
  const items = await attachLivePoImages(docs.map((d) => d.toJSON()));
  res.json({ count: items.length, items });
});

export const getPO = asyncHandler(async (req, res) => {
  const po = await PurchaseOrder.findOne({
    _id: req.params.id,
    companyId: req.company._id,
  })
    .populate('createdBy', 'name email role')
    .populate('approvedBy', 'name email role')
    .populate('rejectedBy', 'name email role')
    .populate('submittedBy', 'name email role')
    .populate('vendorId', 'name phone email');
  if (!po) return res.status(404).json({ error: 'Purchase order not found' });
  const [withImage] = await attachLivePoImages([po.toJSON()]);
  res.json(withImage);
});

export const createPO = asyncHandler(async (req, res) => {
  if (!isManagerOrAbove(req.user.role)) {
    return res.status(403).json({ error: 'Manager role required' });
  }
  const {
    vendorId,
    vendorName,
    items,
    shippingCost,
    discountAmount,
    notes,
    submit,
    // Optional tracking fields — both dates default to null when omitted.
    orderDate,
    expectedArrivalDate,
    trackingStage,
    // Payment status (full_paid | partial_paid | not_paid). Defaults
    // are applied in normalisePaymentStatus below so create + update
    // share the same clamp rules.
    paymentStatus,
    partialPaidAmount,
  } = req.body || {};

  // Resolve vendor — accept an existing id or create one inline from name.
  let vendor = null;
  if (vendorId) {
    vendor = await Vendor.findOne({
      _id: vendorId,
      companyId: req.company._id,
    });
    if (!vendor)
      return res.status(404).json({ error: 'Vendor not found' });
  } else if (vendorName?.trim()) {
    vendor = await Vendor.findOne({
      companyId: req.company._id,
      name: vendorName.trim(),
    });
    if (!vendor) {
      vendor = await Vendor.create({
        companyId: req.company._id,
        name: vendorName.trim(),
        createdBy: req.user._id,
      });
    }
  }

  const normalisedItems = normaliseItems(items);
  const { subtotal, total, discount } = recalc(
    normalisedItems,
    shippingCost,
    discountAmount,
  );
  const poNumber = await nextPoNumber(req.company._id);

  const status = submit ? 'pending' : 'draft';
  const payment = normalisePaymentStatus({
    paymentStatus,
    partialPaidAmount,
    total,
  });
  const po = await PurchaseOrder.create({
    companyId: req.company._id,
    poNumber,
    vendorId: vendor?._id || null,
    vendorName: vendor?.name || vendorName?.trim() || '',
    status,
    items: normalisedItems,
    subtotal,
    shippingCost: Number(shippingCost) || 0,
    discountAmount: discount,
    total,
    paymentStatus: payment.paymentStatus,
    partialPaidAmount: payment.partialPaidAmount,
    notes: (notes || '').toString(),
    createdBy: req.user._id,
    submittedAt: submit ? new Date() : null,
    submittedBy: submit ? req.user._id : null,
    orderDate: parseOptionalDate(orderDate),
    expectedArrivalDate: parseOptionalDate(expectedArrivalDate),
    trackingStage:
      PO_TRACKING_STAGES.includes(trackingStage) ? trackingStage : 'pending',
  });
  res.status(201).json(po);
});

// Tiny helper — accept either an ISO string, a Date, or null/undefined.
// Returns a Date or null. Rejects "Invalid Date" silently.
function parseOptionalDate(v) {
  if (!v) return null;
  const d = new Date(v);
  return Number.isFinite(d.getTime()) ? d : null;
}

export const updatePO = asyncHandler(async (req, res) => {
  if (!isManagerOrAbove(req.user.role)) {
    return res.status(403).json({ error: 'Manager role required' });
  }
  const po = await PurchaseOrder.findOne({
    _id: req.params.id,
    companyId: req.company._id,
  });
  if (!po) return res.status(404).json({ error: 'Purchase order not found' });
  // Snapshot the pre-edit state for the audit diff. `toObject()`
  // captures a plain copy so subsequent mutations to `po` don't
  // overwrite our reference.
  const poBefore = po.toObject();
  // Edit gating (operator request):
  //   · master / owner → unrestricted, edits never affect status
  //   · manager        → may edit at any status, but editing anything
  //                       past `pending` (approved / receiving / closed)
  //                       reverses received stock + lots and bumps the
  //                       PO back to `pending` for re-approval. The
  //                       idea: an owner approved a specific set of
  //                       line items; if a non-owner mutates them
  //                       later, the approval no longer covers the
  //                       current state, so it has to be re-issued.
  const ownerEditing = isTrueOwner(req.user.role);
  const POST_APPROVAL_STATUSES = new Set([
    'approved',
    'receiving',
    'closed',
  ]);
  const triggersReset =
    !ownerEditing && POST_APPROVAL_STATUSES.has(po.status);

  const {
    vendorId,
    vendorName,
    items,
    shippingCost,
    discountAmount,
    notes,
    orderDate,
    expectedArrivalDate,
    trackingStage,
    paymentStatus,
    partialPaidAmount,
  } = req.body || {};

  if (vendorId !== undefined) {
    const vendor = vendorId
      ? await Vendor.findOne({ _id: vendorId, companyId: req.company._id })
      : null;
    po.vendorId = vendor?._id || null;
    po.vendorName = vendor?.name || vendorName?.trim() || '';
  } else if (vendorName !== undefined) {
    po.vendorName = (vendorName || '').toString().trim();
  }
  if (items !== undefined) {
    po.items = normaliseItems(items);
  }
  if (shippingCost !== undefined) po.shippingCost = Number(shippingCost) || 0;
  if (discountAmount !== undefined) {
    po.discountAmount = Math.max(0, Number(discountAmount) || 0);
  }
  if (notes !== undefined) po.notes = notes;
  if (orderDate !== undefined) po.orderDate = parseOptionalDate(orderDate);
  if (expectedArrivalDate !== undefined) {
    po.expectedArrivalDate = parseOptionalDate(expectedArrivalDate);
  }
  if (
    trackingStage !== undefined &&
    PO_TRACKING_STAGES.includes(trackingStage)
  ) {
    po.trackingStage = trackingStage;
  }

  const { subtotal, total, discount } = recalc(
    po.items,
    po.shippingCost,
    po.discountAmount,
  );
  po.subtotal = subtotal;
  po.discountAmount = discount;
  po.total = total;

  // Payment status — only touched when the caller explicitly sent
  // either field. Re-runs normalisation against the (possibly
  // recalculated) total so the partial amount stays clamped after a
  // line-item edit that shrunk the PO.
  if (paymentStatus !== undefined || partialPaidAmount !== undefined) {
    const payment = normalisePaymentStatus({
      paymentStatus:
        paymentStatus !== undefined ? paymentStatus : po.paymentStatus,
      partialPaidAmount:
        partialPaidAmount !== undefined
          ? partialPaidAmount
          : po.partialPaidAmount,
      total,
    });
    po.paymentStatus = payment.paymentStatus;
    po.partialPaidAmount = payment.partialPaidAmount;
  } else {
    // Even if the operator didn't touch payment, re-clamp the partial
    // amount in case the recalc shrank the PO below it.
    if (
      po.paymentStatus === 'partial_paid' &&
      po.partialPaidAmount > total
    ) {
      po.partialPaidAmount = +total.toFixed(2);
    }
  }

  // ── Re-approval reset (non-owner edit on a post-approval PO) ─────
  // Run the same reversal helper Delete uses (CostLots + WC stock),
  // then wipe approval / receive metadata and reset quantityReceived
  // so the lifecycle starts cleanly. The PO ends up in `pending`
  // status with the new line items waiting for the owner to re-approve.
  let cleanup = null;
  if (triggersReset) {
    cleanup = await reverseReceivedPo({ po, companyId: req.company._id });
    po.status = 'pending';
    po.approvedAt = null;
    po.approvedBy = null;
    po.approvalSignature = '';
    // enum is ['typed','drawn',null] — '' would fail validation.
    po.approvalSignatureType = null;
    po.receivedAt = null;
    po.receivedBy = null;
    // Drop any auto-generated approval certificate doc — the new
    // approval will produce a fresh one when the owner re-approves.
    if (Array.isArray(po.documents) && po.documents.length) {
      const stripped = [];
      for (const d of po.documents) {
        if (d.kind === 'approval_certificate') {
          try {
            fs.unlinkSync(diskPath(po, d.filename));
          } catch {
            /* ignore */
          }
        } else {
          stripped.push(d);
        }
      }
      po.documents = stripped;
    }
    // Reset per-line received quantities.
    for (const it of po.items || []) it.quantityReceived = 0;
    po.submittedAt = new Date();
    po.submittedBy = req.user._id;
  }

  await po.save();
  // Field-level diff for the audit log. Fire-and-forget — the mutation
  // middleware already records the action + actor + IP; this is the
  // before/after delta on top of that. Failure inside writeDiff is
  // swallowed so it can never block the save.
  writeDiff({
    req,
    targetType: 'PurchaseOrder',
    targetId: po._id,
    before: poBefore,
    after: po,
    action: 'purchase-orders.update',
  });

  if (triggersReset) {
    try {
      await Promise.all([
        invalidate('dashboard:'),
        invalidate('products:'),
        invalidate('orders:'),
      ]);
    } catch {
      /* ignore */
    }
    return res.json({
      ...po.toJSON(),
      _reset: { triggered: true, cleanup },
    });
  }

  res.json(po);
});

// Quick endpoint just for changing the tracking stage from the PO list /
// detail without going through the full update form. Manager+ can call.
export const updatePOTracking = asyncHandler(async (req, res) => {
  if (!isManagerOrAbove(req.user.role)) {
    return res.status(403).json({ error: 'Manager role required' });
  }
  const po = await PurchaseOrder.findOne({
    _id: req.params.id,
    companyId: req.company._id,
  });
  if (!po) return res.status(404).json({ error: 'Purchase order not found' });
  const { trackingStage, orderDate, expectedArrivalDate } = req.body || {};
  if (
    trackingStage !== undefined &&
    !PO_TRACKING_STAGES.includes(trackingStage)
  ) {
    return res.status(400).json({
      error: `trackingStage must be one of: ${PO_TRACKING_STAGES.join(', ')}`,
    });
  }
  if (trackingStage !== undefined) po.trackingStage = trackingStage;
  if (orderDate !== undefined) po.orderDate = parseOptionalDate(orderDate);
  if (expectedArrivalDate !== undefined) {
    po.expectedArrivalDate = parseOptionalDate(expectedArrivalDate);
  }
  await po.save();
  res.json(po);
});

export const submitPO = asyncHandler(async (req, res) => {
  const po = await PurchaseOrder.findOne({
    _id: req.params.id,
    companyId: req.company._id,
  });
  if (!po) return res.status(404).json({ error: 'Purchase order not found' });
  if (po.status !== 'draft' && po.status !== 'rejected') {
    return res
      .status(400)
      .json({ error: `Cannot submit a PO in "${po.status}" status` });
  }
  if (po.items.length === 0) {
    return res.status(400).json({ error: 'Add at least one item first' });
  }
  // Re-submitting a rejected PO clears the rejection metadata so the next
  // approval cycle isn't polluted by the previous owner's reasoning.
  if (po.status === 'rejected') {
    po.rejectedAt = null;
    po.rejectedBy = null;
    po.rejectionReason = '';
  }
  po.status = 'pending';
  po.submittedAt = new Date();
  po.submittedBy = req.user._id;
  await po.save();
  res.json(po);
});

export const approvePO = asyncHandler(async (req, res) => {
  if (!isOwnerOrMaster(req.user.role)) {
    return res.status(403).json({ error: 'Owner or master required' });
  }
  const po = await PurchaseOrder.findOne({
    _id: req.params.id,
    companyId: req.company._id,
  });
  if (!po) return res.status(404).json({ error: 'Purchase order not found' });
  if (po.status !== 'pending') {
    return res
      .status(400)
      .json({ error: `Cannot approve a PO in "${po.status}" status` });
  }

  const { signature, signatureType } = req.body || {};
  if (!signature) {
    return res.status(400).json({ error: 'Signature is required' });
  }
  if (!['typed', 'drawn'].includes(signatureType)) {
    return res
      .status(400)
      .json({ error: 'signatureType must be "typed" or "drawn"' });
  }

  po.status = 'approved';
  po.approvedAt = new Date();
  po.approvedBy = req.user._id;
  po.approvalSignature = signature;
  po.approvalSignatureType = signatureType;

  // Generate the auto-cert PDF and attach it to the documents list. We do
  // this BEFORE saving so a generation failure surfaces before the state
  // change is persisted.
  try {
    const dir = poDir(po);
    fs.mkdirSync(dir, { recursive: true });
    // The certificate is meant to be signed in the OWNER's name (the
    // legal authority of the company), even when a manager clicks
    // Approve. Find an owner of this company; fall back to the actual
    // approver if no owner is on file.
    const owner = await User.findOne({
      companyId: req.company._id,
      role: 'owner',
      isActive: { $ne: false },
    }).sort({ createdAt: 1 });
    const approverInfo = owner
      ? { name: owner.name, email: owner.email, role: 'owner' }
      : { name: req.user.name, email: req.user.email, role: req.user.role };
    const cert = await generateApprovalCertificate({
      po,
      approver: approverInfo,
      // Audit fields: who actually clicked Approve. Surfaced under the
      // owner line so the cert stays legally clean while still
      // recording the operator who pressed the button.
      actor: {
        name: req.user.name,
        email: req.user.email,
        role: req.user.role,
      },
      signature,
      signatureType,
      outDir: dir,
      company: req.company,
    });
    po.documents.push({
      ...cert,
      uploadedBy: req.user._id,
    });
  } catch (err) {
    return res.status(500).json({
      error: `Failed to generate approval certificate: ${err.message}`,
    });
  }

  await po.save();
  res.json(po);
});

export const rejectPO = asyncHandler(async (req, res) => {
  if (!isOwnerOrMaster(req.user.role)) {
    return res.status(403).json({ error: 'Owner or master required' });
  }
  const po = await PurchaseOrder.findOne({
    _id: req.params.id,
    companyId: req.company._id,
  });
  if (!po) return res.status(404).json({ error: 'Purchase order not found' });
  // Operator request: reject must also work on an APPROVED PO that
  // hasn't been received yet. The intent: the owner approved by
  // mistake (wrong vendor, wrong amount) and wants to undo before the
  // stock side-effects kick in.
  //
  // Receiving / closed POs are NOT rejectable here — those have
  // already created CostLots + bumped WC stock, and the right tool
  // for those is Delete (which runs the reversal helper). Keeping
  // reject "clean" of stock side-effects makes the two actions easy
  // to reason about: reject = cancel before goods arrive,
  // delete = wipe everything including received inventory.
  const REJECTABLE_STATUSES = new Set(['pending', 'approved']);
  if (!REJECTABLE_STATUSES.has(po.status)) {
    return res.status(400).json({
      error:
        po.status === 'receiving' || po.status === 'closed'
          ? `Cannot reject a "${po.status}" PO — it has already received stock. Use Delete instead (it reverses stock + lots).`
          : `Cannot reject a PO in "${po.status}" status`,
    });
  }
  const { reason } = req.body || {};
  // Clear approval metadata so the rejected PO doesn't carry a
  // stale "approved on …" timestamp from the previous lifecycle.
  if (po.status === 'approved') {
    po.approvedAt = null;
    po.approvedBy = null;
    po.approvalSignature = '';
    // enum is ['typed','drawn',null] — '' would fail validation.
    po.approvalSignatureType = null;
  }
  po.status = 'rejected';
  po.rejectedAt = new Date();
  po.rejectedBy = req.user._id;
  po.rejectionReason = (reason || '').toString();
  await po.save();
  res.json(po);
});

export const deletePO = asyncHandler(async (req, res) => {
  const po = await PurchaseOrder.findOne({
    _id: req.params.id,
    companyId: req.company._id,
  });
  if (!po) return res.status(404).json({ error: 'Purchase order not found' });
  if (po.status !== 'draft' && !isOwnerOrMaster(req.user.role)) {
    return res.status(400).json({
      error: 'Only drafts can be deleted (or contact an owner / master)',
    });
  }

  // Reverse the side-effects of receive (CostLots + WC stock bumps)
  // before we drop the PO record. See reverseReceivedPo for details.
  const cleanup = await reverseReceivedPo({
    po,
    companyId: req.company._id,
  });

  // Best-effort delete on disk for attached docs.
  for (const d of po.documents || []) {
    try {
      fs.unlinkSync(diskPath(po, d.filename));
    } catch {
      /* ignore */
    }
  }
  await po.deleteOne();

  // Bust caches so the dashboard / products / lots views reflect the
  // removed inventory immediately.
  try {
    await Promise.all([
      invalidate('dashboard:'),
      invalidate('products:'),
      invalidate('orders:'),
    ]);
  } catch {
    /* ignore */
  }

  res.json({ ok: true, cleanup });
});

// ─── File upload / download ─────────────────────────────────────────────────
function uploadsRoot() {
  return path.join(process.cwd(), 'uploads', 'purchase-orders');
}
function poDir(po) {
  return path.join(uploadsRoot(), String(po.companyId), String(po._id));
}
function diskPath(po, filename) {
  return path.join(poDir(po), filename);
}

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
}

export const uploadDocument = asyncHandler(async (req, res) => {
  const po = await PurchaseOrder.findOne({
    _id: req.params.id,
    companyId: req.company._id,
  });
  if (!po) return res.status(404).json({ error: 'Purchase order not found' });
  if (!req.file) return res.status(400).json({ error: 'No file uploaded' });
  if (!ALLOWED_MIME.has(req.file.mimetype)) {
    return res.status(400).json({
      error: 'Only images (jpg/png/webp/gif) and PDFs are supported',
    });
  }

  ensureDir(poDir(po));
  const safeOriginal = (req.file.originalname || 'file').replace(
    /[^\w.\-]+/g,
    '_',
  );
  const filename = `${Date.now()}-${safeOriginal}`;
  fs.writeFileSync(diskPath(po, filename), req.file.buffer);

  po.documents.push({
    filename,
    originalName: req.file.originalname,
    mime: req.file.mimetype,
    size: req.file.size,
    uploadedBy: req.user._id,
  });
  await po.save();
  res.status(201).json(po);
});

export const deleteDocument = asyncHandler(async (req, res) => {
  const po = await PurchaseOrder.findOne({
    _id: req.params.id,
    companyId: req.company._id,
  });
  if (!po) return res.status(404).json({ error: 'Purchase order not found' });
  const docId = req.params.docId;
  const doc = po.documents.id(docId);
  if (!doc) return res.status(404).json({ error: 'Document not found' });
  // Only the uploader (or owner/master) can delete.
  if (
    String(doc.uploadedBy) !== String(req.user._id) &&
    !isOwnerOrMaster(req.user.role)
  ) {
    return res.status(403).json({ error: 'Not allowed to remove this file' });
  }
  try {
    fs.unlinkSync(diskPath(po, doc.filename));
  } catch {
    /* ignore */
  }
  doc.deleteOne();
  await po.save();
  res.json(po);
});

/**
 * Receive an approved PO into stock as cost lots.
 *
 * For each row the caller wants to receive, we:
 *   1. Create one CostLot (productId/variationId/cost/quantity)
 *   2. Bump WooCommerce stock for that product
 *   3. Add `quantity` to `po.items[i].quantityReceived`
 *
 * After all rows are processed we decide the PO's new status:
 *   - every item's quantityReceived >= quantity → status='closed', tracking='delivered'
 *   - some items partially received                → status='receiving', tracking='on_warehouse'
 *   - nothing actually received (validation gave 0)→ no state change
 *
 * Body shape:
 *   {
 *     rows: [{ itemId, quantity, cost? }],
 *     receivedAt?: ISO, shippingMethod?: 'air'|'ship'|'land'|'other', notes?: string
 *   }
 */
export const receivePO = asyncHandler(async (req, res) => {
  if (!isManagerOrAbove(req.user.role)) {
    return res.status(403).json({ error: 'Manager role required' });
  }
  const po = await PurchaseOrder.findOne({
    _id: req.params.id,
    companyId: req.company._id,
  });
  if (!po) return res.status(404).json({ error: 'Purchase order not found' });
  if (!['approved', 'receiving'].includes(po.status)) {
    return res.status(400).json({
      error: `Only approved POs can be received (this one is "${po.status}")`,
    });
  }

  const {
    rows = [],
    receivedAt,
    shippingMethod,
    notes,
    // Optional override — the actual freight cost the operator paid
    // can differ from what was estimated when the PO was created (e.g.
    // the final carrier invoice came in higher). When provided we use
    // this for THIS receive's freight allocation AND update the PO so
    // any later partial-receive and the PO totals stay in sync.
    shippingCost: shippingCostOverride,
    // Optional PO-edit overrides — mirror the same field set the PO
    // form exposes so the operator can correct vendor name, discount,
    // payment status, line items, tracking, etc. AT RECEIVE TIME
    // instead of having to bounce back to the edit drawer. Each is
    // applied only when explicitly sent; everything else stays as-is.
    vendorId,
    vendorName,
    items: editedItems,
    discountAmount,
    paymentStatus,
    partialPaidAmount,
    orderDate,
    expectedArrivalDate,
    trackingStage,
  } = req.body || {};

  // ── Apply PO-edit overrides BEFORE receive validation so the
  //    quantity checks below run against the latest item list and the
  //    freight allocation reads the operator's edited line weights /
  //    quantities. Snapshot the PO first so the activity-log diff
  //    captures the field-level deltas.
  const poBeforeReceive = po.toObject();
  let poEdited = false;

  // Vendor: same resolution rules as updatePO (look up by id; fall
  // back to the typed name string).
  if (vendorId !== undefined) {
    const vendor = vendorId
      ? await Vendor.findOne({ _id: vendorId, companyId: req.company._id })
      : null;
    po.vendorId = vendor?._id || null;
    po.vendorName = vendor?.name || vendorName?.trim() || '';
    poEdited = true;
  } else if (vendorName !== undefined) {
    po.vendorName = (vendorName || '').toString().trim();
    poEdited = true;
  }

  // Line items: replace wholesale — but PRESERVE the quantityReceived
  // counter on rows whose (productId, variationId) pair was already
  // partially received. The edit drawer's normaliseItems doesn't carry
  // that field; rebuilding the array would otherwise wipe the partial-
  // receive history and let the operator over-receive the next time.
  if (editedItems !== undefined) {
    const prevReceived = new Map();
    for (const old of po.items) {
      const key = `${old.productId}:${old.variationId || ''}`;
      prevReceived.set(key, Number(old.quantityReceived) || 0);
    }
    const next = normaliseItems(editedItems);
    for (const it of next) {
      const key = `${it.productId}:${it.variationId || ''}`;
      if (prevReceived.has(key)) {
        it.quantityReceived = Math.min(
          prevReceived.get(key),
          Number(it.quantity) || 0,
        );
      }
    }
    po.items = next;
    poEdited = true;
  }

  if (discountAmount !== undefined) {
    po.discountAmount = Math.max(0, Number(discountAmount) || 0);
    poEdited = true;
  }
  if (orderDate !== undefined) {
    po.orderDate = parseOptionalDate(orderDate);
    poEdited = true;
  }
  if (expectedArrivalDate !== undefined) {
    po.expectedArrivalDate = parseOptionalDate(expectedArrivalDate);
    poEdited = true;
  }
  if (
    trackingStage !== undefined &&
    PO_TRACKING_STAGES.includes(trackingStage)
  ) {
    po.trackingStage = trackingStage;
    poEdited = true;
  }

  if (!Array.isArray(rows) || rows.length === 0) {
    return res.status(400).json({ error: 'rows array is required' });
  }

  // Resolve the freight figure used for THIS receive. Validate it's a
  // non-negative number when explicitly provided; otherwise fall back
  // to whatever the PO has on file.
  let effectiveShipping = Number(po.shippingCost) || 0;
  let shippingChanged = false;
  if (shippingCostOverride !== undefined && shippingCostOverride !== null) {
    const n = Number(shippingCostOverride);
    if (!Number.isFinite(n) || n < 0) {
      return res
        .status(400)
        .json({ error: 'shippingCost must be a non-negative number' });
    }
    if (+n.toFixed(2) !== +(Number(po.shippingCost) || 0).toFixed(2)) {
      effectiveShipping = n;
      shippingChanged = true;
    }
  }

  // Payment status — clamps run against the recalculated total below
  // so the partial amount can't outrun a discount that was just added.
  if (paymentStatus !== undefined || partialPaidAmount !== undefined) {
    const provisional = recalc(po.items, effectiveShipping, po.discountAmount);
    const payment = normalisePaymentStatus({
      paymentStatus:
        paymentStatus !== undefined ? paymentStatus : po.paymentStatus,
      partialPaidAmount:
        partialPaidAmount !== undefined
          ? partialPaidAmount
          : po.partialPaidAmount,
      total: provisional.total,
    });
    po.paymentStatus = payment.paymentStatus;
    po.partialPaidAmount = payment.partialPaidAmount;
    poEdited = true;
  }

  // Build a quick lookup so we can validate each row references a real
  // PO item and doesn't try to receive more than what's still pending.
  const itemsById = new Map();
  for (const it of po.items) {
    itemsById.set(String(it._id), it);
  }

  const receivedDate = parseOptionalDate(receivedAt) || new Date();
  const shipping = sanitizeShipping(shippingMethod);
  const noteBody = (notes || `Received from PO ${po.poNumber}`).toString();

  // Validate everything up front before any side-effects.
  const planned = [];
  for (const r of rows) {
    const itemId = String(r.itemId || '');
    const item = itemsById.get(itemId);
    if (!item) {
      return res
        .status(400)
        .json({ error: `Unknown PO item id: ${r.itemId}` });
    }
    const qty = Math.floor(Number(r.quantity));
    if (!Number.isFinite(qty) || qty <= 0) continue; // skip zero-qty rows
    const remaining =
      Number(item.quantity) - Number(item.quantityReceived || 0);
    if (qty > remaining) {
      return res.status(400).json({
        error: `Cannot receive ${qty} of "${item.productName}" — only ${remaining} remaining`,
      });
    }
    const costOverride =
      r.cost !== undefined && r.cost !== null ? Number(r.cost) : null;
    const cost =
      costOverride != null && Number.isFinite(costOverride) && costOverride >= 0
        ? costOverride
        : Number(item.unitCost);
    planned.push({ item, quantity: qty, cost });
  }
  if (planned.length === 0) {
    return res
      .status(400)
      .json({ error: 'Nothing to receive — every row had quantity 0' });
  }

  // Side-effects: lots + WP stock + item.quantityReceived. Failures on
  // WP stock are non-fatal (matches the createCostLot behaviour) — the
  // lot is still created so analytics stay consistent.
  //
  // All cost records produced by this single receive share one batchId
  // so the Lots page can roll them up into one logical lot. We tag the
  // source PO too so the grouped row can label itself.
  const batchId = `po-${po._id}-${Date.now()}`;
  // The PO's lump-sum shipping cost gets allocated across this
  // receive's lots, then FOLDED INTO each lot's per-unit `cost` so
  // every downstream consumer (FIFO COGS, Lots aggregates, dashboard
  // Product Cost breakdown) sees the true landed cost without any
  // further math.
  //
  // Allocation method:
  //   · weight-share — when EVERY line carries productWeight > 0
  //   · quantity-share — fallback when any line is missing weight
  //
  // The original `lot.shippingCost` field is zeroed because the cost
  // has been absorbed into `lot.cost`; keeping a non-zero value there
  // would risk double-counting if a future surface added it back in.
  // Use effectiveShipping (override if supplied, else the PO's saved
  // value) for the allocation. If the operator overrode it, persist
  // the new value to the PO + recalculate its total so downstream
  // surfaces (PO detail, finance breakdown) stay consistent.
  if (shippingChanged) {
    po.shippingCost = effectiveShipping;
    const { subtotal, total, discount } = recalc(
      po.items,
      po.shippingCost,
      po.discountAmount,
    );
    po.subtotal = subtotal;
    po.discountAmount = discount;
    po.total = total;
  }
  const totalPoShipping = effectiveShipping;
  const allocation = allocateShippingShares(planned, totalPoShipping);
  // Vendor discount gets allocated by the same rules as shipping
  // (weight-share when every line is weighed, qty-share otherwise) and
  // SUBTRACTED from the landed unit cost. Net effect: a 10% vendor
  // discount reduces every product's per-unit cost in inventory and
  // FIFO COGS, exactly as the operator expects.
  const totalPoDiscount = Number(po.discountAmount) || 0;
  const discountAllocation = allocateShippingShares(planned, totalPoDiscount);
  const createdLots = [];
  const stockResults = [];
  for (let i = 0; i < planned.length; i++) {
    const p = planned[i];
    const allocatedFreight = allocation.shares[i] || 0;
    const freightPerUnit =
      p.quantity > 0 ? allocatedFreight / p.quantity : 0;
    const allocatedDiscount = discountAllocation.shares[i] || 0;
    const discountPerUnit =
      p.quantity > 0 ? allocatedDiscount / p.quantity : 0;
    // Landed unit cost = vendor unit cost + this lot's freight per
    // unit − this lot's discount per unit. Clamped at 0 so a discount
    // larger than the product's cost can never push the lot negative.
    // Rounded to 4dp so 13.157894… stays representable; FIFO
    // weighted-average rounds later for display.
    const landedUnitCost = Math.max(
      0,
      +(Number(p.cost) + freightPerUnit - discountPerUnit).toFixed(4),
    );
    const lot = await CostLot.create({
      companyId: req.company._id,
      productId: Number(p.item.productId),
      variationId: p.item.variationId ? Number(p.item.variationId) : null,
      cost: landedUnitCost,
      quantity: p.quantity,
      shippingMethod: shipping,
      // Zeroed deliberately — the allocated freight has been absorbed
      // into `cost` above. Keeping the audit trail on a separate
      // ledger (the source PO carries totalPoShipping) is enough.
      shippingCost: 0,
      notes: noteBody,
      receivedAt: receivedDate,
      batchId,
      sourcePoId: po._id,
      sourcePoNumber: po.poNumber,
      createdBy: req.user._id,
    });
    createdLots.push(lot);

    // Bump WP stock — only for product-level (variation-level needs the
    // variations API which we don't drive here).
    if (!lot.variationId) {
      try {
        const product = await fetchProduct(lot.productId);
        const previous =
          typeof product?.stock_quantity === 'number'
            ? product.stock_quantity
            : 0;
        const next = previous + p.quantity;
        await setStockDbFirst(
          lot.productId,
          { stock_quantity: next, stock_status: next > 0 ? 'instock' : 'outofstock' },
          { source: 'po-receive' },
        );
        stockResults.push({
          productId: lot.productId,
          from: previous,
          to: next,
          added: p.quantity,
        });
      } catch (e) {
        logger.warn(
          `[po-receive] stock bump failed for ${lot.productId}: ${e.message}`,
        );
        stockResults.push({
          productId: lot.productId,
          error: e.message,
        });
      }
    }

    // Track receipt on the PO item.
    p.item.quantityReceived =
      Number(p.item.quantityReceived || 0) + p.quantity;
  }

  // Decide new PO state.
  const fullyReceived = po.items.every(
    (it) => Number(it.quantityReceived || 0) >= Number(it.quantity),
  );
  if (fullyReceived) {
    po.status = 'closed';
    po.trackingStage = 'delivered';
  } else {
    po.status = 'receiving';
    po.trackingStage = 'on_warehouse';
  }
  if (!po.receivedAt) po.receivedAt = receivedDate;
  po.receivedBy = req.user._id;

  await po.save();
  // If the operator edited PO fields as part of the receive call,
  // record the same field-level diff the edit drawer would have
  // produced. The receive side-effects (lots, stock, status flip)
  // already get a generic mutation row from the middleware.
  if (poEdited) {
    writeDiff({
      req,
      targetType: 'PurchaseOrder',
      targetId: po._id,
      before: poBeforeReceive,
      after: po,
      action: 'purchase-orders.receive.edit',
    });
  }

  await Promise.all([invalidate('dashboard:'), invalidate('products:')]);

  res.json({
    po,
    lotsCreated: createdLots.length,
    stockResults,
    closed: fullyReceived,
  });
});

export const serveDocument = asyncHandler(async (req, res) => {
  const po = await PurchaseOrder.findOne({
    _id: req.params.id,
    companyId: req.company._id,
  });
  if (!po) return res.status(404).end();
  const doc = po.documents.id(req.params.docId);
  if (!doc) return res.status(404).end();
  const fp = diskPath(po, doc.filename);
  if (!fs.existsSync(fp)) return res.status(404).end();

  res.setHeader('Content-Type', doc.mime || 'application/octet-stream');
  res.setHeader(
    'Content-Disposition',
    `inline; filename="${encodeURIComponent(doc.originalName || doc.filename)}"`,
  );
  fs.createReadStream(fp).pipe(res);
});
