import { useEffect, useRef, useState } from 'react';
import {
  X,
  CheckCircle2,
  XCircle,
  FileText,
  Image as ImageIcon,
  Building2,
  AlertTriangle,
  ClipboardCheck,
  Clock,
  Trash2,
  Pencil,
  Upload,
  Award,
  Truck,
  PackageCheck,
} from 'lucide-react';
import clsx from 'clsx';
import {
  fetchPurchaseOrder,
  approvePurchaseOrder,
  rejectPurchaseOrder,
  deletePurchaseOrder,
  fetchCapitalBalance,
  fetchBusinessValue,
  purchaseOrderDocBlob,
  uploadPurchaseOrderDoc,
  deletePurchaseOrderDoc,
  updatePurchaseOrderTracking,
  resolveAssetUrl,
} from '../api/client.js';
import Spinner from './Spinner.jsx';
import SignaturePad from './SignaturePad.jsx';
import ReceivePOAsLotsModal from './ReceivePOAsLotsModal.jsx';
import { useToast } from './Toast.jsx';
import { useDialog } from './Dialog.jsx';
import { useAuth } from '../hooks/useAuth.jsx';
import {
  STATUS_TONE,
  STATUS_LABEL,
  TRACKING_STAGES,
  TRACKING_LABEL,
  TRACKING_TONE,
} from './purchaseOrderStatus.js';

const toDateInput = (d) =>
  d ? new Date(d).toISOString().slice(0, 10) : '';
const fmtDate = (d) =>
  d ? new Date(d).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' }) : '—';

const fmt = (n) =>
  new Intl.NumberFormat('en-IN', { maximumFractionDigits: 2 }).format(
    Number(n) || 0,
  );

export default function PurchaseOrderDetail({ poId, onClose, onChanged, onEdit }) {
  const { user } = useAuth();
  const isOwner = ['master', 'owner', 'manager'].includes(user?.role);
  const isManager = ['master', 'owner', 'manager'].includes(user?.role);
  // STRICT owner check — true only for actual owner/master, NOT
  // managers. Drives the "manager edit triggers re-approval" warning
  // and the dialog that explains the stock-reversal consequence.
  const isTrueOwner = ['master', 'owner'].includes(user?.role);
  const toast = useToast();
  const dialog = useDialog();

  const [po, setPo] = useState(null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(null);
  const [signatureMode, setSignatureMode] = useState('typed');
  const [signatureText, setSignatureText] = useState('');
  const [drawnSig, setDrawnSig] = useState(null);
  const sigPadRef = useRef(null);
  const docInputRef = useRef(null);
  const [balance, setBalance] = useState(null);
  const [businessValue, setBusinessValue] = useState(null);
  const [receiveOpen, setReceiveOpen] = useState(false);

  // Operator-defined "Cash on Bank" — falls back to raw ledger balance
  // if business-value endpoint is unavailable.
  const cashOnBank =
    businessValue?.breakdown?.capitalBalance ??
    (typeof balance?.balance === 'number' ? balance.balance : null);

  const reload = async () => {
    setError(null);
    try {
      // Fetch the PO + the operator-defined "Cash on Bank" figure
      // (Finance page's Capital Balance — Ledger + Profit − Lifetime
      // Stock − In-transit). We surface this on the approval card so
      // the operator approves against the same number they see on the
      // Finance and Purchases pages.
      const [p, b, bv] = await Promise.all([
        fetchPurchaseOrder(poId),
        isOwner ? fetchCapitalBalance().catch(() => null) : Promise.resolve(null),
        isOwner ? fetchBusinessValue().catch(() => null) : Promise.resolve(null),
      ]);
      setPo(p);
      setBalance(b);
      setBusinessValue(bv);
    } catch (e) {
      setError(e.response?.data?.error || e.message);
    }
  };

  useEffect(() => {
    if (poId) reload();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [poId]);

  const onApprove = async () => {
    let signatureValue;
    if (signatureMode === 'typed') {
      if (!signatureText.trim()) {
        toast.error('Type your name to sign the approval');
        return;
      }
      signatureValue = signatureText.trim();
    } else {
      const dataUrl = sigPadRef.current?.toDataURL?.();
      if (!dataUrl || sigPadRef.current?.isEmpty?.()) {
        toast.error('Draw your signature before approving');
        return;
      }
      signatureValue = dataUrl;
    }

    if (typeof cashOnBank === 'number' && cashOnBank < po.total) {
      const ok = await dialog.confirm({
        title: 'Cash on bank may be insufficient',
        message: `Current cash on bank is ৳ ${fmt(cashOnBank)}, but this PO will eventually cost ৳ ${fmt(po.total)} on receipt of goods. Approve anyway?`,
        confirmLabel: 'Approve anyway',
        variant: 'danger',
      });
      if (!ok) return;
    }
    setBusy('approve');
    try {
      await approvePurchaseOrder(po.id, {
        signature: signatureValue,
        signatureType: signatureMode,
      });
      toast.success(`${po.poNumber} approved — certificate generated`);
      onChanged?.();
      onClose?.();
    } catch (e) {
      toast.error(e.response?.data?.error || e.message);
    } finally {
      setBusy(null);
    }
  };

  const onUploadDocs = async (fileList) => {
    if (!fileList?.length || !po?.id) return;
    setBusy('upload');
    try {
      let updated;
      for (const f of fileList) {
        updated = await uploadPurchaseOrderDoc(po.id, f);
      }
      if (updated) setPo(updated);
      toast.success(`${fileList.length} file(s) attached`);
    } catch (e) {
      toast.error(e.response?.data?.error || e.message);
    } finally {
      setBusy(null);
      if (docInputRef.current) docInputRef.current.value = '';
    }
  };

  const onDeleteDoc = async (docId) => {
    const ok = await dialog.confirm({
      title: 'Remove this attachment?',
      message: 'This deletes the file from the PO permanently.',
      variant: 'danger',
      confirmLabel: 'Remove',
    });
    if (!ok) return;
    try {
      const updated = await deletePurchaseOrderDoc(po.id, docId);
      setPo(updated);
    } catch (e) {
      toast.error(e.response?.data?.error || e.message);
    }
  };

  const onReject = async () => {
    const reason = await dialog.prompt({
      title: 'Reason for rejection',
      message: 'Tell the manager what to fix.',
      placeholder: 'e.g. Cost is too high, get another quote',
      confirmLabel: 'Reject',
      variant: 'danger',
    });
    if (reason == null) return;
    setBusy('reject');
    try {
      await rejectPurchaseOrder(po.id, { reason: reason || '' });
      toast.success(`${po.poNumber} rejected`);
      onChanged?.();
      onClose?.();
    } catch (e) {
      toast.error(e.response?.data?.error || e.message);
    } finally {
      setBusy(null);
    }
  };

  const onDelete = async () => {
    const ok = await dialog.confirm({
      title: `Delete ${po.poNumber}?`,
      message: `This permanently removes the purchase order (status: ${po.status}) and every attached document — including the auto-generated approval certificate if there is one. This cannot be undone.`,
      confirmLabel: 'Delete permanently',
      variant: 'danger',
    });
    if (!ok) return;
    setBusy('delete');
    try {
      await deletePurchaseOrder(po.id);
      toast.success(`${po.poNumber} deleted`);
      onChanged?.();
      onClose?.();
    } catch (e) {
      toast.error(e.response?.data?.error || e.message);
    } finally {
      setBusy(null);
    }
  };

  const insufficientCapital =
    isOwner && typeof cashOnBank === 'number' && po
      ? cashOnBank < po.total
      : false;

  // Owner / master can delete ANY PO from this drawer (drafts, rejected,
  // or post-approval). Manager can only delete drafts (handled by the
  // backend).
  const canDelete = isOwner && po?.status;
  // Manager-or-above can edit ANY PO regardless of status. A non-owner's
  // edit on a submitted/approved PO sends it back to Pending for
  // re-approval (handled on the backend + flagged by editWillTriggerReset).
  const canEditDraft = !!onEdit && (isTrueOwner || isManager);
  // Receive-into-stock: approved or partially-received POs only.
  const canReceive =
    isManager && ['approved', 'receiving'].includes(po?.status);
  // Reject is now available on `approved` POs too (operator request) —
  // useful when the owner approved by mistake and wants to undo
  // before the stock side-effects kick in. `pending` still shows the
  // reject button inside the existing approval card; this header
  // version is for `approved`.
  const canRejectApproved = isOwner && po?.status === 'approved';
  // Manager edits to an approved+ PO reverse stock + lots and reset
  // status to `pending` for re-approval. Show a clear confirmation
  // dialog before opening the edit form so it isn't a surprise.
  const editWillTriggerReset =
    !isTrueOwner &&
    ['approved', 'receiving', 'closed'].includes(po?.status);
  const handleEditClick = async () => {
    if (editWillTriggerReset) {
      const ok = await dialog.confirm({
        title: `Edit ${po.poNumber}?`,
        message: `This PO is in "${po.status}" status. Because you're not the owner, editing it will:
• Reverse the WooCommerce stock that was added on receive
• Remove the stock lots this PO created
• Reset the PO back to Pending and clear the existing approval

The owner will need to approve the updated PO before stock can be received again. Continue?`,
        confirmLabel: 'Edit & reset to pending',
        variant: 'danger',
      });
      if (!ok) return;
    }
    onEdit?.(po);
  };

  return (
    <div className="fixed inset-0 z-50 flex">
      <div className="absolute inset-0 bg-slate-950/40 backdrop-blur-sm" onClick={onClose} />
      <div className="relative ml-auto flex h-full w-full max-w-2xl flex-col border-l border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-950">
        <div className="sticky top-0 z-10 flex items-center justify-between border-b border-slate-200/70 bg-white/80 px-5 py-4 backdrop-blur-xl dark:border-slate-800/70 dark:bg-slate-950/80">
          <div className="min-w-0">
            <div className="text-lg font-bold text-slate-900 dark:text-white">
              {po?.poNumber || 'Loading…'}
            </div>
            {po && (
              <div className="mt-0.5 flex items-center gap-2 text-xs text-slate-500">
                <span
                  className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[10px] font-bold ring-1 ${STATUS_TONE[po.status] || STATUS_TONE.draft}`}
                >
                  {STATUS_LABEL[po.status] || po.status}
                </span>
                <span>· {new Date(po.createdAt).toLocaleString()}</span>
              </div>
            )}
          </div>
          <div className="flex items-center gap-1">
            {canReceive && (
              <button
                onClick={() => setReceiveOpen(true)}
                title="Receive PO items into stock as a stock entry"
                className="inline-flex items-center gap-1.5 rounded-lg bg-gradient-to-br from-emerald-500 to-teal-600 px-2.5 py-1.5 text-xs font-semibold text-white shadow-sm shadow-emerald-500/30 hover:from-emerald-600 hover:to-teal-700"
              >
                <PackageCheck size={12} />
                Receive into stock
              </button>
            )}
            {canRejectApproved && (
              <button
                onClick={onReject}
                disabled={busy === 'reject'}
                title="Reject this approved PO — must be done before goods arrive"
                className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-100 disabled:opacity-50 dark:border-rose-900/60 dark:bg-rose-950/30 dark:text-rose-300 dark:hover:bg-rose-950/50"
              >
                {busy === 'reject' ? <Spinner size={12} /> : <XCircle size={12} />}
                Reject
              </button>
            )}
            {canEditDraft && (
              <button
                onClick={handleEditClick}
                title={
                  editWillTriggerReset
                    ? 'Edit (will reset to Pending and reverse stock — needs re-approval)'
                    : 'Edit this PO'
                }
                className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-semibold ${
                  editWillTriggerReset
                    ? 'border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100 dark:border-amber-700 dark:bg-amber-950/30 dark:text-amber-300 dark:hover:bg-amber-950/50'
                    : 'border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100 dark:border-emerald-900/60 dark:bg-emerald-950/30 dark:text-emerald-300 dark:hover:bg-emerald-950/50'
                }`}
              >
                <Pencil size={12} />
                Edit
                {editWillTriggerReset && <span className="text-[10px]">⚠</span>}
              </button>
            )}
            {canDelete && (
              <button
                onClick={onDelete}
                disabled={busy === 'delete'}
                title="Delete this PO permanently"
                className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-100 disabled:opacity-50 dark:border-rose-900/60 dark:bg-rose-950/30 dark:text-rose-300 dark:hover:bg-rose-950/50"
              >
                {busy === 'delete' ? <Spinner size={12} /> : <Trash2 size={12} />}
                Delete
              </button>
            )}
            <button onClick={onClose} className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800">
              <X size={18} />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-5">
          {error && (
            <div className="mb-4 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300">
              {error}
            </div>
          )}

          {!po ? (
            <Spinner.Block label="Loading purchase order…" />
          ) : (
            <>
              {/* Vendor */}
              <Card>
                <Header label="Vendor" icon={Building2} />
                <div className="font-medium text-slate-900 dark:text-white">
                  {po.vendorName || '—'}
                </div>
                {po.vendorId?.phone && (
                  <div className="text-xs text-slate-500">{po.vendorId.phone}</div>
                )}
              </Card>

              {/* Tracking — visible once the PO has tracking info or is past
                  draft/pending. Manager+ can update the stage / dates inline. */}
              {(po.orderDate ||
                po.expectedArrivalDate ||
                ['approved', 'receiving', 'closed'].includes(po.status)) && (
                <TrackingCard
                  po={po}
                  canEdit={
                    isManager &&
                    ['approved', 'receiving', 'closed'].includes(po.status)
                  }
                  onUpdated={(updated) => {
                    setPo(updated);
                    onChanged?.();
                  }}
                />
              )}

              {/* Items */}
              <Card>
                <Header label={`Items (${po.items.length})`} icon={ClipboardCheck} />
                <ul className="divide-y divide-slate-100 dark:divide-slate-800">
                  {po.items.map((it, i) => (
                    <li key={i} className="flex items-center gap-3 py-2 text-sm">
                      {it.productImage ? (
                        <img
                          src={resolveAssetUrl(it.productImage)}
                          alt=""
                          className="h-10 w-10 shrink-0 rounded-lg object-cover ring-1 ring-slate-200/70 dark:ring-slate-700/70"
                        />
                      ) : (
                        <div className="h-10 w-10 shrink-0 rounded-lg bg-slate-100 dark:bg-slate-800" />
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-slate-900 dark:text-white">
                          {it.productName}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {it.productSku && `SKU ${it.productSku} · `}
                          × {it.quantity} @ ৳ {fmt(it.unitCost)}
                        </div>
                      </div>
                      <div className="font-mono font-semibold text-slate-900 dark:text-white">
                        ৳ {fmt(it.lineTotal)}
                      </div>
                    </li>
                  ))}
                </ul>
                <div className="mt-2 space-y-1 border-t border-slate-200 pt-2 text-sm dark:border-slate-700">
                  <Row label="Subtotal" value={`৳ ${fmt(po.subtotal)}`} />
                  {po.shippingCost > 0 && (
                    <Row label="Shipping" value={`৳ ${fmt(po.shippingCost)}`} />
                  )}
                  {Number(po.discountAmount) > 0 && (
                    <Row
                      label="Discount"
                      value={`− ৳ ${fmt(po.discountAmount)}`}
                    />
                  )}
                  <Row
                    label="Total"
                    value={`৳ ${fmt(po.total)}`}
                    big
                  />
                  {(() => {
                    const status = po.paymentStatus || 'full_paid';
                    const paid =
                      status === 'full_paid'
                        ? Number(po.total) || 0
                        : status === 'partial_paid'
                          ? Number(po.partialPaidAmount) || 0
                          : 0;
                    const tone =
                      status === 'full_paid'
                        ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-200'
                        : status === 'partial_paid'
                          ? 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-200'
                          : 'bg-rose-100 text-rose-800 dark:bg-rose-900/40 dark:text-rose-200';
                    const label =
                      status === 'full_paid'
                        ? 'Full paid'
                        : status === 'partial_paid'
                          ? 'Partially paid'
                          : 'Not paid';
                    return (
                      <div className="mt-2 flex items-center justify-between gap-2 border-t border-slate-200 pt-2 text-xs dark:border-slate-700">
                        <span className="text-slate-500">Payment</span>
                        <span className="flex items-center gap-2">
                          <span
                            className={`rounded-full px-2 py-0.5 font-semibold ${tone}`}
                          >
                            {label}
                          </span>
                          {status !== 'not_paid' && (
                            <span className="font-medium text-slate-700 dark:text-slate-200">
                              ৳ {fmt(paid)}
                            </span>
                          )}
                        </span>
                      </div>
                    );
                  })()}
                </div>
              </Card>

              {/* Documents — shows manual uploads + auto-generated certificates */}
              <Card>
                <Header
                  label={`Documents (${po.documents?.length || 0})`}
                  icon={FileText}
                />
                {(po.documents || []).length === 0 ? (
                  <div className="rounded-lg border border-dashed border-slate-300 bg-slate-50/40 p-3 text-center text-xs text-slate-500 dark:border-slate-700 dark:bg-slate-900/40">
                    No documents attached.
                  </div>
                ) : (
                  <ul className="space-y-1.5">
                    {po.documents.map((d) => (
                      <DocItem
                        key={d._id || d.id}
                        poId={po.id}
                        doc={d}
                        canDelete={
                          d.kind !== 'approval_certificate' &&
                          ['draft', 'pending', 'rejected'].includes(po.status) &&
                          isManager
                        }
                        onDelete={() => onDeleteDoc(d._id || d.id)}
                      />
                    ))}
                  </ul>
                )}
                {/* Owner upload area — visible while pending so the owner
                    can optionally attach supporting documents. */}
                {isOwner && po.status === 'pending' && (
                  <>
                    <label className="mt-2 flex cursor-pointer items-center justify-center gap-2 rounded-xl border border-dashed border-emerald-300 bg-emerald-50/40 px-4 py-3 text-xs font-semibold text-emerald-700 hover:bg-emerald-100/40 dark:border-emerald-900/60 dark:bg-emerald-950/30 dark:text-emerald-300">
                      {busy === 'upload' ? (
                        <Spinner size={13} />
                      ) : (
                        <Upload size={13} />
                      )}
                      <span>
                        Upload supporting document (optional)
                      </span>
                      <input
                        ref={docInputRef}
                        type="file"
                        multiple
                        accept="image/*,application/pdf"
                        className="hidden"
                        onChange={(e) =>
                          onUploadDocs(Array.from(e.target.files || []))
                        }
                      />
                    </label>
                    <p className="mt-1 text-[11px] text-slate-500">
                      Vendor invoice, payment proof, or any evidence justifying
                      this purchase. Image or PDF, up to 15 MB.
                    </p>
                  </>
                )}
              </Card>

              {po.notes && (
                <Card>
                  <Header label="Notes" />
                  <p className="whitespace-pre-wrap text-sm text-slate-700 dark:text-slate-300">
                    {po.notes}
                  </p>
                </Card>
              )}

              {/* Timeline */}
              <Card>
                <Header label="Timeline" icon={Clock} />
                <ul className="space-y-2 text-xs">
                  <Event
                    label="Created"
                    when={po.createdAt}
                    by={po.createdBy?.name || po.createdBy?.email}
                  />
                  {po.submittedAt && (
                    <Event
                      label="Submitted for approval"
                      when={po.submittedAt}
                      by={po.submittedBy?.name || po.submittedBy?.email}
                    />
                  )}
                  {po.approvedAt && (
                    <Event
                      label="Approved"
                      when={po.approvedAt}
                      by={po.approvedBy?.name || po.approvedBy?.email}
                      detail={
                        po.approvalSignature
                          ? `Signed: ${po.approvalSignatureType === 'typed' ? `"${po.approvalSignature}"` : 'drawn'}`
                          : null
                      }
                      tone="emerald"
                    />
                  )}
                  {po.rejectedAt && (
                    <Event
                      label="Rejected"
                      when={po.rejectedAt}
                      by={po.rejectedBy?.name || po.rejectedBy?.email}
                      detail={po.rejectionReason || null}
                      tone="rose"
                    />
                  )}
                </ul>
              </Card>

              {/* Owner approval area */}
              {isOwner && po.status === 'pending' && (
                <Card>
                  <Header label="Owner approval" icon={CheckCircle2} />
                  {insufficientCapital && (
                    <div className="mb-2 flex items-start gap-2 rounded-lg border border-amber-300 bg-amber-50 p-2.5 text-xs text-amber-800 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300">
                      <AlertTriangle size={14} className="mt-0.5 shrink-0" />
                      <span>
                        Cash on bank ৳ {fmt(cashOnBank)} is below this PO's ৳{' '}
                        {fmt(po.total)}. You can still approve, but cash will
                        go negative on receipt of goods.
                      </span>
                    </div>
                  )}
                  {/* Signature mode toggle */}
                  <div className="mb-2 flex gap-1">
                    <button
                      onClick={() => setSignatureMode('typed')}
                      className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${
                        signatureMode === 'typed'
                          ? 'bg-emerald-500 text-white'
                          : 'border border-slate-200 bg-white text-slate-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'
                      }`}
                    >
                      Type to sign
                    </button>
                    <button
                      onClick={() => setSignatureMode('drawn')}
                      className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${
                        signatureMode === 'drawn'
                          ? 'bg-emerald-500 text-white'
                          : 'border border-slate-200 bg-white text-slate-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'
                      }`}
                    >
                      Draw signature
                    </button>
                  </div>

                  {signatureMode === 'typed' ? (
                    <input
                      value={signatureText}
                      onChange={(e) => setSignatureText(e.target.value)}
                      placeholder="Type your full name to sign"
                      className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 font-mono text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                    />
                  ) : (
                    <SignaturePad
                      ref={sigPadRef}
                      onChange={setDrawnSig}
                      width={520}
                      height={150}
                    />
                  )}

                  <p className="mt-2 inline-flex items-center gap-1 text-[11px] text-slate-500">
                    <Award size={11} />
                    On approval, an Approval Certificate PDF is generated with
                    your signature and attached to this PO.
                  </p>

                  <div className="mt-3 flex gap-2">
                    <button
                      onClick={onReject}
                      disabled={!!busy}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 bg-white px-3 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-50 disabled:opacity-60 dark:border-rose-900/60 dark:bg-slate-900 dark:text-rose-300 dark:hover:bg-rose-950/30"
                    >
                      {busy === 'reject' ? <Spinner size={13} /> : <XCircle size={13} />}
                      Reject
                    </button>
                    <button
                      onClick={onApprove}
                      disabled={
                        !!busy ||
                        (signatureMode === 'typed'
                          ? !signatureText.trim()
                          : !drawnSig)
                      }
                      className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-gradient-to-br from-emerald-500 to-teal-600 px-4 py-2 text-sm font-semibold text-white shadow-lg shadow-emerald-500/30 disabled:opacity-60"
                    >
                      {busy === 'approve' ? <Spinner size={13} /> : <CheckCircle2 size={13} />}
                      Approve & sign
                    </button>
                  </div>
                </Card>
              )}
            </>
          )}
        </div>
      </div>

      {/* Receive into stock as cost lots */}
      <ReceivePOAsLotsModal
        open={receiveOpen}
        po={po}
        onClose={() => setReceiveOpen(false)}
        onReceived={(updated) => {
          if (updated) setPo(updated);
          onChanged?.();
        }}
      />
    </div>
  );
}

function Card({ children }) {
  return (
    <div className="mb-3 rounded-xl border border-slate-200 bg-white/40 p-4 dark:border-slate-800 dark:bg-slate-900/40">
      {children}
    </div>
  );
}

function Header({ label, icon: Icon }) {
  return (
    <div className="mb-2 flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
      {Icon && <Icon size={11} />}
      <span>{label}</span>
    </div>
  );
}

function Row({ label, value, big }) {
  return (
    <div className={`flex items-center justify-between ${big ? 'text-base font-bold text-slate-900 dark:text-white' : 'text-slate-700 dark:text-slate-300'}`}>
      <span>{label}</span>
      <span className="font-mono">{value}</span>
    </div>
  );
}

function Event({ label, when, by, detail, tone = 'slate' }) {
  const toneCls = {
    slate: 'border-slate-300 bg-slate-100 text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-400',
    emerald: 'border-emerald-400 bg-emerald-100 text-emerald-700 dark:border-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300',
    rose: 'border-rose-400 bg-rose-100 text-rose-700 dark:border-rose-700 dark:bg-rose-900/40 dark:text-rose-300',
  }[tone];
  return (
    <li className="flex gap-2">
      <div className={`mt-1 h-2 w-2 shrink-0 rounded-full border ${toneCls}`} />
      <div className="min-w-0 flex-1">
        <div className="text-slate-900 dark:text-slate-100">
          <span className="font-semibold">{label}</span>
          {by && <span className="text-slate-500"> · by {by}</span>}
        </div>
        <div className="text-[11px] text-slate-500">
          {new Date(when).toLocaleString()}
        </div>
        {detail && (
          <div className="mt-0.5 text-[11px] italic text-slate-600 dark:text-slate-400">
            {detail}
          </div>
        )}
      </div>
    </li>
  );
}

function TrackingCard({ po, canEdit, onUpdated }) {
  const toast = useToast();
  const [editing, setEditing] = useState(false);
  const [stage, setStage] = useState(po.trackingStage || 'pending');
  const [orderDate, setOrderDate] = useState(toDateInput(po.orderDate));
  const [expectedArrivalDate, setExpectedArrivalDate] = useState(
    toDateInput(po.expectedArrivalDate),
  );
  const [saving, setSaving] = useState(false);

  // Keep the local form in sync if the parent reloads the PO.
  useEffect(() => {
    setStage(po.trackingStage || 'pending');
    setOrderDate(toDateInput(po.orderDate));
    setExpectedArrivalDate(toDateInput(po.expectedArrivalDate));
  }, [po.trackingStage, po.orderDate, po.expectedArrivalDate]);

  const save = async () => {
    setSaving(true);
    try {
      const updated = await updatePurchaseOrderTracking(po.id, {
        trackingStage: stage,
        orderDate: orderDate || null,
        expectedArrivalDate: expectedArrivalDate || null,
      });
      onUpdated?.(updated);
      setEditing(false);
      toast.success('Tracking updated');
    } catch (e) {
      toast.error(e.response?.data?.error || e.message);
    } finally {
      setSaving(false);
    }
  };

  const quickAdvance = async (nextStage) => {
    setSaving(true);
    try {
      const updated = await updatePurchaseOrderTracking(po.id, {
        trackingStage: nextStage,
      });
      onUpdated?.(updated);
      toast.success(`Moved to ${TRACKING_LABEL[nextStage]}`);
    } catch (e) {
      toast.error(e.response?.data?.error || e.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card>
      <Header label="Tracking" icon={Truck} />

      {/* Read-only view */}
      {!editing && (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={clsx(
                'inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-bold ring-1',
                TRACKING_TONE[po.trackingStage] || TRACKING_TONE.pending,
              )}
            >
              {TRACKING_LABEL[po.trackingStage] || po.trackingStage}
            </span>
            {po.trackingAutoAdvancedAt && po.trackingStage === 'ordered' && (
              <span className="text-[10px] italic text-slate-500">
                auto-advanced on {fmtDate(po.trackingAutoAdvancedAt)}
              </span>
            )}
          </div>

          <div className="mt-3 grid grid-cols-2 gap-3 text-xs">
            <div>
              <div className="font-semibold uppercase tracking-wider text-slate-500">
                Order date
              </div>
              <div className="mt-0.5 text-slate-800 dark:text-slate-200">
                {fmtDate(po.orderDate)}
              </div>
            </div>
            <div>
              <div className="font-semibold uppercase tracking-wider text-slate-500">
                Expected arrival
              </div>
              <div className="mt-0.5 text-slate-800 dark:text-slate-200">
                {fmtDate(po.expectedArrivalDate)}
              </div>
            </div>
          </div>

          {canEdit && (
            <div className="mt-3 flex flex-wrap items-center gap-1.5">
              {/* Quick-advance: show the next stage as a one-click button */}
              {(() => {
                const idx = TRACKING_STAGES.indexOf(po.trackingStage);
                const next =
                  idx >= 0 && idx < TRACKING_STAGES.length - 1
                    ? TRACKING_STAGES[idx + 1]
                    : null;
                if (!next) return null;
                return (
                  <button
                    onClick={() => quickAdvance(next)}
                    disabled={saving}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-gradient-to-br from-emerald-500 to-teal-600 px-3 py-1.5 text-xs font-semibold text-white shadow-sm shadow-emerald-500/30 disabled:opacity-60"
                  >
                    {saving ? <Spinner size={11} /> : <Truck size={11} />}
                    Advance to {TRACKING_LABEL[next]}
                  </button>
                );
              })()}
              <button
                onClick={() => setEditing(true)}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                <Pencil size={11} />
                Edit
              </button>
            </div>
          )}
        </>
      )}

      {/* Edit mode */}
      {editing && (
        <>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <Field label="Stage">
              <select
                value={stage}
                onChange={(e) => setStage(e.target.value)}
                className="h-9 w-full rounded-lg border border-slate-200 bg-white px-2 text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
              >
                {TRACKING_STAGES.map((s) => (
                  <option key={s} value={s}>
                    {TRACKING_LABEL[s] || s}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Order date">
              <input
                type="date"
                value={orderDate}
                onChange={(e) => setOrderDate(e.target.value)}
                className="h-9 w-full rounded-lg border border-slate-200 bg-white px-2 text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
              />
            </Field>
            <Field label="Expected arrival">
              <input
                type="date"
                value={expectedArrivalDate}
                onChange={(e) => setExpectedArrivalDate(e.target.value)}
                className="h-9 w-full rounded-lg border border-slate-200 bg-white px-2 text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
              />
            </Field>
          </div>
          <p className="mt-2 text-[11px] text-slate-500">
            When an order date is set and the PO is approved, the system
            auto-advances from <em>Pending</em> to <em>Ordered</em> on that
            date. After that, change stages manually as the parcel moves.
          </p>
          <div className="mt-3 flex gap-2">
            <button
              onClick={() => {
                setEditing(false);
                setStage(po.trackingStage || 'pending');
                setOrderDate(toDateInput(po.orderDate));
                setExpectedArrivalDate(toDateInput(po.expectedArrivalDate));
              }}
              disabled={saving}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              Cancel
            </button>
            <button
              onClick={save}
              disabled={saving}
              className="inline-flex items-center gap-1.5 rounded-lg bg-gradient-to-br from-emerald-500 to-teal-600 px-3 py-1.5 text-xs font-semibold text-white shadow-sm shadow-emerald-500/30 disabled:opacity-60"
            >
              {saving ? <Spinner size={11} /> : <CheckCircle2 size={11} />}
              Save tracking
            </button>
          </div>
        </>
      )}
    </Card>
  );
}

function Field({ label, children }) {
  return (
    <label className="block">
      <div className="mb-1 text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
        {label}
      </div>
      {children}
    </label>
  );
}

function DocItem({ poId, doc, canDelete, onDelete }) {
  const [busy, setBusy] = useState(false);
  const isImage = doc.mime?.startsWith('image/');
  const isCert = doc.kind === 'approval_certificate';
  const open = async () => {
    setBusy(true);
    try {
      const blob = await purchaseOrderDocBlob(poId, doc._id || doc.id);
      const url = URL.createObjectURL(blob);
      window.open(url, '_blank', 'noopener,noreferrer');
    } finally {
      setBusy(false);
    }
  };
  return (
    <li
      className={`flex items-center gap-2 rounded-lg border px-2.5 py-2 text-xs ${
        isCert
          ? 'border-emerald-300 bg-emerald-50/40 dark:border-emerald-900/60 dark:bg-emerald-950/20'
          : 'border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900/40'
      }`}
    >
      <div
        className={`flex h-8 w-8 shrink-0 items-center justify-center rounded ${
          isCert
            ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
            : 'bg-slate-100 text-slate-500 dark:bg-slate-800'
        }`}
      >
        {isCert ? (
          <Award size={14} />
        ) : isImage ? (
          <ImageIcon size={14} />
        ) : (
          <FileText size={14} />
        )}
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1.5">
          <button
            onClick={open}
            disabled={busy}
            className={`truncate text-left font-medium ${
              isCert
                ? 'text-emerald-800 hover:text-emerald-900 dark:text-emerald-200 dark:hover:text-white'
                : 'text-slate-800 hover:text-emerald-700 dark:text-slate-100 dark:hover:text-emerald-300'
            }`}
          >
            {doc.originalName || doc.filename}
          </button>
          {isCert && (
            <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-[9px] font-bold text-emerald-700 dark:text-emerald-300">
              auto-generated
            </span>
          )}
        </div>
        <div className="text-[10px] text-slate-500">
          {Math.round((doc.size || 0) / 1024)} KB
          {isCert && ' · stamped on approval with owner signature'}
        </div>
      </div>
      {canDelete && (
        <button
          onClick={onDelete}
          title="Remove this attachment"
          className="rounded p-1 text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/30"
        >
          <Trash2 size={12} />
        </button>
      )}
    </li>
  );
}
