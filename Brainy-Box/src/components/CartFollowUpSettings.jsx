import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { X, Mail, MessageCircle, RotateCcw, Save, Zap } from 'lucide-react';
import clsx from 'clsx';
import {
  fetchCartFollowUpSettings,
  updateCartFollowUpSettings,
  fetchEmailTemplates,
  fetchAutomations,
} from '../api/client.js';
import { useToast } from './Toast.jsx';
import Spinner from './Spinner.jsx';

/**
 * Carts → Settings. Edits the two templates the "Follow up" action uses.
 *
 * These are deliberately separate from the automation builder's
 * cart_abandoned templates: this is a human picking one cart and
 * reaching out, so the copy is written person-to-person rather than as
 * a broadcast.
 */

const VARS = [
  ['customerFirstName', 'First name — falls back to "গ্রাহক" when unknown'],
  ['cartTotal', 'Cart total, formatted (৳ 1,850)'],
  ['cartItemsText', 'Item list as plain text — WhatsApp'],
  ['cartItemsHtml', 'Item list as an HTML table — email'],
  ['cartUrl', 'Link back to the cart'],
  ['storeName', 'Your store name'],
  ['storePhone', 'Your contact number'],
  ['whatsappUrl', 'Your WhatsApp link'],
];

export default function CartFollowUpSettings({ open, onClose }) {
  const toast = useToast();
  const [tab, setTab] = useState('email');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [defaults, setDefaults] = useState(null);
  const [templates, setTemplates] = useState([]);
  const [automations, setAutomations] = useState([]);
  const [form, setForm] = useState({
    emailTemplateId: '',
    emailSubject: '',
    emailBody: '',
    whatsappMessage: '',
    automationId: '',
  });
  // A saved template wins over the inline copy, so the raw editors are
  // disabled while one is selected rather than silently ignored.
  const usingTemplate = !!form.emailTemplateId;

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setLoading(true);
    fetchCartFollowUpSettings()
      .then((d) => {
        if (cancelled) return;
        setForm({
          emailTemplateId: d.settings?.emailTemplateId || '',
          emailSubject: d.settings?.emailSubject || '',
          emailBody: d.settings?.emailBody || '',
          whatsappMessage: d.settings?.whatsappMessage || '',
          automationId: d.settings?.automationId || '',
        });
        setDefaults(d.defaults || null);
      })
      .catch(() => !cancelled && toast.error('Could not load follow-up settings'))
      .finally(() => !cancelled && setLoading(false));

    // Non-fatal: without the list the picker just shows "Custom", and
    // the inline editors still work.
    // channel:'email' only — an EmailTemplate can also be a WhatsApp or
    // Facebook message (those have no subject and plain-text bodies), and
    // offering one here would send an unstyled email.
    fetchEmailTemplates({ channel: 'email' })
      .then((d) => !cancelled && setTemplates(d.items || d.templates || []))
      .catch(() => {});
    // cart_abandoned only — this picker is specifically "which scheduled
    // recovery sequence does the Carts list track", not automations in
    // general.
    fetchAutomations({ event: 'cart_abandoned' })
      .then((d) => !cancelled && setAutomations(d.items || []))
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [open, toast]);

  const save = async () => {
    setSaving(true);
    try {
      await updateCartFollowUpSettings(form);
      toast.success('Follow-up templates saved');
      onClose();
    } catch (err) {
      toast.error(err?.response?.data?.error || 'Could not save');
    } finally {
      setSaving(false);
    }
  };

  const resetToDefault = () => {
    if (!defaults) return;
    setForm(
      tab === 'email'
        ? {
            ...form,
            emailTemplateId: '',
            emailSubject: defaults.emailSubject,
            emailBody: defaults.emailBody,
          }
        : { ...form, whatsappMessage: defaults.whatsappMessage },
    );
    toast.success('Reset to the default Bangla template — not saved yet');
  };

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-4">
      <div className="absolute inset-0 bg-slate-950/60 backdrop-blur-sm" onClick={onClose} />

      <div className="relative flex h-[92vh] w-full max-w-3xl flex-col overflow-hidden rounded-t-2xl border border-slate-200 bg-white shadow-2xl sm:h-auto sm:max-h-[88vh] sm:rounded-2xl dark:border-slate-800 dark:bg-slate-900">

        <div className="flex items-center gap-3 border-b border-slate-200 px-5 py-4 dark:border-slate-800">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-emerald-500 to-teal-600 text-white shadow-lg shadow-emerald-500/25">
            <Mail size={16} />
          </div>
          <div className="min-w-0">
            <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
              Follow-up templates
            </h2>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Used by the Follow up button on each cart
            </p>
          </div>
          <button
            onClick={onClose}
            className="ml-auto rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800"
            aria-label="Close"
          >
            <X size={16} />
          </button>
        </div>

        <div className="flex gap-1 border-b border-slate-200 px-4 dark:border-slate-800">
          {[
            ['email', 'Email', Mail],
            ['whatsapp', 'WhatsApp', MessageCircle],
            ['automation', 'Automation', Zap],
          ].map(([id, label, Icon]) => (
            <button
              key={id}
              onClick={() => setTab(id)}
              className={clsx(
                '-mb-px inline-flex items-center gap-1.5 border-b-2 px-4 py-2.5 text-sm font-medium transition',
                tab === id
                  ? 'border-emerald-600 text-emerald-700 dark:text-emerald-400'
                  : 'border-transparent text-slate-500 hover:text-slate-700 dark:hover:text-slate-300',
              )}
            >
              <Icon size={13} />
              {label}
            </button>
          ))}
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
          {loading ? (
            <div className="py-16 text-center">
              <Spinner size={18} />
            </div>
          ) : tab === 'email' ? (
            <div className="space-y-4">
              <Field
                label="Use a saved email template"
                hint={
                  usingTemplate
                    ? 'The template below is sent as-is. Edit it in Email → Templates, where you get preview and test send.'
                    : 'Or leave this on “Custom” and write the email inline here.'
                }
              >
                <select
                  value={form.emailTemplateId}
                  onChange={(e) => setForm({ ...form, emailTemplateId: e.target.value })}
                  className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm outline-none focus:border-emerald-400 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                >
                  <option value="">Custom (written below)</option>
                  {templates.map((t) => (
                    <option key={t.id || t._id} value={t.id || t._id}>
                      {t.name}
                      {t.kind ? ` · ${t.kind}` : ''}
                    </option>
                  ))}
                </select>
              </Field>

              <Field label="Subject">
                <input
                  value={form.emailSubject}
                  disabled={usingTemplate}
                  onChange={(e) => setForm({ ...form, emailSubject: e.target.value })}
                  className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm outline-none focus:border-emerald-400 disabled:bg-slate-50 disabled:text-slate-400 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:disabled:bg-slate-800/50"
                />
              </Field>
              <Field label="Body (HTML)" hint="Your email layout wraps this — header, footer and logo are added automatically.">
                <textarea
                  value={form.emailBody}
                  disabled={usingTemplate}
                  onChange={(e) => setForm({ ...form, emailBody: e.target.value })}
                  rows={16}
                  spellCheck={false}
                  className="w-full rounded-lg border border-slate-200 bg-white p-3 font-mono text-[12px] leading-relaxed outline-none focus:border-emerald-400 disabled:bg-slate-50 disabled:text-slate-400 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:disabled:bg-slate-800/50"
                />
              </Field>
            </div>
          ) : tab === 'whatsapp' ? (
            <Field
              label="WhatsApp message"
              hint="Plain text only — wa.me renders no HTML. *text* is WhatsApp's own bold markup."
            >
              <textarea
                value={form.whatsappMessage}
                onChange={(e) => setForm({ ...form, whatsappMessage: e.target.value })}
                rows={16}
                className="w-full rounded-lg border border-slate-200 bg-white p-3 text-sm leading-relaxed outline-none focus:border-emerald-400 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
              />
            </Field>
          ) : (
            <div className="space-y-4">
              <Field
                label="Recovery automation"
                hint="The Carts list's Recovery column tracks each shopper's progress through this ONE automation — separate from the manual Follow-up copy on the other two tabs. Only automations triggered by cart_abandoned show up here."
              >
                <select
                  value={form.automationId}
                  onChange={(e) => setForm({ ...form, automationId: e.target.value })}
                  className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm outline-none focus:border-emerald-400 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                >
                  <option value="">None attached — Recovery column stays empty</option>
                  {automations.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.title}
                      {a.isActive === false ? ' · Off' : ''}
                    </option>
                  ))}
                </select>
              </Field>
              {automations.length === 0 && (
                <p className="text-[11px] text-slate-500">
                  No cart_abandoned automations yet.{' '}
                  <Link
                    to="/automations/flow/new"
                    className="font-medium text-emerald-600 hover:underline dark:text-emerald-400"
                  >
                    Create one →
                  </Link>
                </p>
              )}
              <p className="text-[11px] text-slate-500">
                Each step becomes one dot in the Recovery column — a Send email/WhatsApp/SMS or Create
                coupon step, in order. Wait steps are just the gaps between dots, not dots themselves.
                Keep this automation a straight chain (no if/else branches) so the order lines up correctly.
              </p>
            </div>
          )}

          {tab !== 'automation' && (
          <div className="mt-5 rounded-xl border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-800/50">
            <h3 className="mb-2 text-[10px] font-bold uppercase tracking-wider text-slate-400">
              Available variables
            </h3>
            <div className="grid gap-1 sm:grid-cols-2">
              {VARS.map(([name, note]) => (
                <div key={name} className="text-[11px] leading-snug">
                  <code className="rounded bg-white px-1 py-0.5 font-mono text-[10px] text-emerald-700 dark:bg-slate-900 dark:text-emerald-400">
                    {`{{${name}}}`}
                  </code>
                  <span className="ml-1.5 text-slate-500">{note}</span>
                </div>
              ))}
            </div>
          </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2 border-t border-slate-200 px-5 py-3 dark:border-slate-800">
          <button
            onClick={resetToDefault}
            disabled={!defaults || tab === 'automation'}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-600 transition hover:bg-slate-50 disabled:opacity-40 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            <RotateCcw size={12} />
            Reset to default
          </button>
          <button
            onClick={onClose}
            className="ml-auto rounded-lg px-3 py-2 text-xs font-semibold text-slate-600 transition hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            Cancel
          </button>
          <button
            onClick={save}
            disabled={saving || loading}
            className="inline-flex items-center gap-1.5 rounded-lg bg-gradient-to-br from-emerald-500 to-teal-600 px-4 py-2 text-xs font-semibold text-white shadow-md shadow-emerald-500/30 transition hover:brightness-110 disabled:opacity-50"
          >
            {saving ? <Spinner size={12} /> : <Save size={12} />}
            Save
          </button>
        </div>
      </div>
    </div>
  );
}

function Field({ label, hint, children }) {
  return (
    <div>
      <label className="mb-1 block text-[11px] font-semibold text-slate-600 dark:text-slate-300">
        {label}
      </label>
      {children}
      {hint && <p className="mt-1 text-[11px] text-slate-500">{hint}</p>}
    </div>
  );
}
