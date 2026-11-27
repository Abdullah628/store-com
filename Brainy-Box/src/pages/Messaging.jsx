import { useEffect, useMemo, useState } from 'react';
import {
  MessageSquare,
  FileText,
  Send,
  Settings as SettingsIcon,
  Plus,
  Trash2,
  Pencil,
  Save,
  TestTube2,
  RefreshCw,
  Search,
  Phone,
  Facebook,
  Instagram,
  ChevronRight,
  Power,
} from 'lucide-react';
import clsx from 'clsx';
import {
  fetchMessageTemplates,
  fetchMessageTemplate,
  createMessageTemplate,
  updateMessageTemplate,
  deleteMessageTemplate,
  generateDefaultMessageTemplates,
  testSendMessageTemplate,
  sendMessageManual,
  fetchMessageLog,
  fetchMessageLogEntry,
  resendMessageLog,
} from '../api/client.js';
import TopBar from '../components/TopBar.jsx';
import Spinner from '../components/Spinner.jsx';
import Skeleton from '../components/Skeleton.jsx';
import StatusTabs from '../components/StatusTabs.jsx';
import Pagination, { paginate, DEFAULT_PAGE_SIZE } from '../components/Pagination.jsx';
import MessagingChannelsSettings from '../components/MessagingChannelsSettings.jsx';
import CountryPhoneInput, {
  combineE164,
  DEFAULT_COUNTRY_ISO,
} from '../components/CountryPhoneInput.jsx';
import { useToast } from '../components/Toast.jsx';
import { useDialog } from '../components/Dialog.jsx';
import { useAuth } from '../hooks/useAuth.jsx';

const CHANNELS = [
  { id: 'sms', label: 'SMS', icon: Phone, accent: 'emerald' },
  { id: 'whatsapp', label: 'WhatsApp', icon: MessageSquare, accent: 'green' },
  { id: 'facebook', label: 'Facebook', icon: Facebook, accent: 'sky' },
  { id: 'instagram', label: 'Instagram', icon: Instagram, accent: 'rose' },
];

const CHANNEL_TONE = {
  sms: 'bg-emerald-500/15 text-emerald-700 ring-emerald-500/30 dark:text-emerald-300',
  whatsapp: 'bg-green-500/15 text-green-700 ring-green-500/30 dark:text-green-300',
  facebook: 'bg-sky-500/15 text-sky-700 ring-sky-500/30 dark:text-sky-300',
  instagram: 'bg-rose-500/15 text-rose-700 ring-rose-500/30 dark:text-rose-300',
};

const STATUS_TONE = {
  sent: 'bg-emerald-500/15 text-emerald-700 ring-emerald-500/30 dark:text-emerald-300',
  delivered: 'bg-teal-500/15 text-teal-700 ring-teal-500/30 dark:text-teal-300',
  scaffolded: 'bg-amber-500/15 text-amber-700 ring-amber-500/30 dark:text-amber-300',
  queued: 'bg-slate-500/15 text-slate-700 ring-slate-500/30 dark:text-slate-300',
  failed: 'bg-rose-500/15 text-rose-700 ring-rose-500/30 dark:text-rose-300',
};

const KINDS = [
  { value: 'custom', label: 'Blank / custom' },
  { value: 'order_processing', label: 'Order received' },
  { value: 'order_shipped', label: 'Order shipped' },
  { value: 'order_completed', label: 'Order delivered' },
  { value: 'order_cancelled', label: 'Order cancelled' },
  { value: 'order_refunded', label: 'Order refunded' },
  { value: 'birthday', label: 'Birthday' },
  { value: 'eid', label: 'Eid' },
  { value: 'new_year', label: 'New Year' },
  { value: 'promotional', label: 'Promotional' },
  { value: 'abandoned_cart', label: 'Abandoned cart' },
  { value: 'review_request', label: 'Review request' },
  { value: 'restock_alert', label: 'Restock alert' },
];

export default function Messaging() {
  const { user } = useAuth();
  const isManager = ['master', 'owner', 'manager'].includes(user?.role);
  const [tab, setTab] = useState('templates');

  const TABS = [
    { id: 'templates', label: 'Templates', icon: FileText },
    { id: 'compose', label: 'Send message', icon: Send },
    { id: 'log', label: 'Sent Log', icon: MessageSquare },
    { id: 'settings', label: 'Settings', icon: SettingsIcon },
  ];

  return (
    <>
      <TopBar
        title="Messaging"
        subtitle="SMS · WhatsApp · Facebook · Instagram"
      />

      <div className="mb-4 flex items-center gap-1 overflow-x-auto rounded-xl border border-slate-200 bg-white/60 p-1 backdrop-blur dark:border-slate-800 dark:bg-slate-900/60">
        {TABS.map((t) => {
          const Icon = t.icon;
          return (
            <button
              key={t.id}
              onClick={() => setTab(t.id)}
              className={clsx(
                'inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg px-3 py-1.5 text-xs font-semibold transition',
                tab === t.id
                  ? 'bg-gradient-to-r from-emerald-500/15 to-teal-500/15 text-emerald-700 dark:text-emerald-300'
                  : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800/60',
              )}
            >
              <Icon size={13} />
              {t.label}
            </button>
          );
        })}
      </div>

      {tab === 'templates' && <TemplatesTab isManager={isManager} />}
      {tab === 'compose' && <ComposeTab />}
      {tab === 'log' && <LogTab />}
      {tab === 'settings' && (
        <div className="rounded-2xl border border-slate-200 bg-white/40 p-4 dark:border-slate-800 dark:bg-slate-900/40">
          <MessagingChannelsSettings />
        </div>
      )}
    </>
  );
}

// ─── Templates tab ─────────────────────────────────────────────────────
function TemplatesTab({ isManager }) {
  const toast = useToast();
  const dialog = useDialog();
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [channel, setChannel] = useState('all');
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);
  const [editor, setEditor] = useState(null); // { template? } when open
  const [seeding, setSeeding] = useState(false);

  const load = async () => {
    setLoading(true);
    try {
      const params = {};
      if (channel !== 'all') params.channel = channel;
      const out = await fetchMessageTemplates(params);
      setItems(out.items || []);
    } catch (e) {
      toast.error(e.response?.data?.error || e.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [channel]);

  useEffect(() => setPage(1), [channel, query]);

  const seedDefaults = async () => {
    setSeeding(true);
    try {
      const r = await generateDefaultMessageTemplates();
      toast.success(
        `Imported ${r.created} starter template${r.created === 1 ? '' : 's'} · skipped ${r.skipped} already-present`,
        { title: 'Starter templates ready' },
      );
      load();
    } catch (e) {
      toast.error(e.response?.data?.error || e.message);
    } finally {
      setSeeding(false);
    }
  };

  const remove = async (t) => {
    const ok = await dialog.confirm({
      title: `Delete "${t.name}"?`,
      message: 'Automations that reference this template will fall back to other templates of the same kind, or to the default channel body.',
      confirmLabel: 'Delete template',
      variant: 'danger',
    });
    if (!ok) return;
    try {
      await deleteMessageTemplate(t.id);
      toast.success('Template deleted');
      load();
    } catch (e) {
      toast.error(e.response?.data?.error || e.message);
    }
  };

  const toggleActive = async (t) => {
    try {
      const updated = await updateMessageTemplate(t.id, {
        isActive: !t.isActive,
      });
      setItems((rows) => rows.map((r) => (r.id === updated.id ? updated : r)));
      toast.success(`Template ${updated.isActive ? 'enabled' : 'disabled'}`);
    } catch (e) {
      toast.error(e.response?.data?.error || e.message);
    }
  };

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return items;
    return items.filter(
      (t) =>
        t.name.toLowerCase().includes(q) ||
        t.body.toLowerCase().includes(q),
    );
  }, [items, query]);

  const { pageRows, totalPages } = useMemo(
    () => paginate(filtered, page, DEFAULT_PAGE_SIZE),
    [filtered, page],
  );

  const channelTabs = [
    { id: 'all', label: 'All', count: items.length },
    ...CHANNELS.map((c) => ({
      id: c.id,
      label: c.label,
      count: items.filter((t) => t.channel === c.id).length,
    })),
  ];

  return (
    <>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <div className="relative flex-1 max-w-xs">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search templates…"
            className="h-9 w-full rounded-xl border border-slate-200 bg-white/70 pl-9 pr-3 text-sm backdrop-blur outline-none focus:border-emerald-400 focus:ring-2 focus:ring-emerald-400/30 dark:border-slate-700 dark:bg-slate-900/60 dark:text-slate-200"
          />
        </div>
        <div className="ml-auto flex items-center gap-2">
          {isManager && (
            <>
              <button
                onClick={seedDefaults}
                disabled={seeding}
                className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                {seeding ? <Spinner size={12} /> : <RefreshCw size={12} />}
                Generate starter templates
              </button>
              <button
                onClick={() => setEditor({ template: null })}
                className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-gradient-to-br from-emerald-500 to-teal-600 px-3 text-xs font-semibold text-white shadow-lg shadow-emerald-500/30"
              >
                <Plus size={13} />
                New template
              </button>
            </>
          )}
        </div>
      </div>

      <StatusTabs tabs={channelTabs} active={channel} onChange={setChannel} />

      {loading ? (
        <div className="space-y-2">
          {Array.from({ length: 6 }).map((_, i) => (
            <Skeleton key={i} height="h-14" />
          ))}
        </div>
      ) : pageRows.length === 0 ? (
        <EmptyState
          icon={FileText}
          title="No templates yet"
          message={
            isManager
              ? 'Click "Generate starter templates" to auto-create a base set, or add your own.'
              : 'A manager can create templates here.'
          }
        />
      ) : (
        <div className="space-y-2">
          {pageRows.map((t) => (
            <TemplateRow
              key={t.id}
              template={t}
              isManager={isManager}
              onEdit={() => setEditor({ template: t })}
              onDelete={() => remove(t)}
              onToggle={() => toggleActive(t)}
            />
          ))}
        </div>
      )}

      <Pagination
        page={page}
        totalPages={totalPages}
        totalCount={filtered.length}
        label="templates"
        onChange={setPage}
      />

      {editor && (
        <TemplateEditor
          template={editor.template}
          onClose={() => setEditor(null)}
          onSaved={() => {
            setEditor(null);
            load();
          }}
        />
      )}
    </>
  );
}

function TemplateRow({ template, isManager, onEdit, onDelete, onToggle }) {
  const channelInfo = CHANNELS.find((c) => c.id === template.channel);
  const Icon = channelInfo?.icon || MessageSquare;
  return (
    <div className="glass flex items-start gap-3 rounded-xl p-3 shadow-sm">
      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-white ring-1 ring-slate-200 dark:bg-slate-900 dark:ring-slate-700">
        <Icon size={15} />
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <div className="truncate text-sm font-semibold text-slate-900 dark:text-white">
            {template.name}
          </div>
          <span
            className={clsx(
              'inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[10px] font-semibold ring-1',
              CHANNEL_TONE[template.channel],
            )}
          >
            {channelInfo?.label || template.channel}
          </span>
          {template.kind && template.kind !== 'custom' && (
            <span className="rounded-md bg-slate-500/10 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600 dark:text-slate-300">
              {KINDS.find((k) => k.value === template.kind)?.label || template.kind}
            </span>
          )}
          {!template.isActive && (
            <span className="rounded-md bg-rose-500/15 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-rose-700 ring-1 ring-rose-500/30 dark:text-rose-300">
              disabled
            </span>
          )}
        </div>
        <p className="mt-1 line-clamp-2 whitespace-pre-wrap text-xs text-slate-600 dark:text-slate-400">
          {template.body}
        </p>
      </div>
      {isManager && (
        <div className="flex shrink-0 items-center gap-1">
          <button
            onClick={onToggle}
            title={template.isActive ? 'Disable' : 'Enable'}
            className={clsx(
              'inline-flex h-7 items-center gap-1 rounded-lg border px-2 text-[11px] font-semibold',
              template.isActive
                ? 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-900/60 dark:bg-emerald-950/30 dark:text-emerald-300'
                : 'border-slate-200 bg-white text-slate-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300',
            )}
          >
            <Power size={11} />
            {template.isActive ? 'On' : 'Off'}
          </button>
          <button
            onClick={onEdit}
            className="inline-flex h-7 items-center gap-1 rounded-lg border border-slate-200 px-2 text-[11px] text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            <Pencil size={11} />
            Edit
          </button>
          <button
            onClick={onDelete}
            className="inline-flex h-7 items-center gap-1 rounded-lg border border-rose-200 px-2 text-[11px] text-rose-600 hover:bg-rose-50 dark:border-rose-900/60 dark:text-rose-400 dark:hover:bg-rose-950/40"
          >
            <Trash2 size={11} />
          </button>
        </div>
      )}
    </div>
  );
}

function TemplateEditor({ template, onClose, onSaved }) {
  const toast = useToast();
  const isEdit = !!template?.id;
  const [form, setForm] = useState(() => ({
    name: template?.name || '',
    kind: template?.kind || 'custom',
    channel: template?.channel || 'sms',
    body: template?.body || '',
    isActive: template?.isActive !== false,
  }));
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testTo, setTestTo] = useState('');

  const save = async () => {
    if (!form.name.trim() || !form.body.trim()) {
      toast.error('Name and body are required');
      return;
    }
    setSaving(true);
    try {
      if (isEdit) {
        await updateMessageTemplate(template.id, form);
        toast.success('Template updated');
      } else {
        await createMessageTemplate(form);
        toast.success('Template created');
      }
      onSaved?.();
    } catch (e) {
      toast.error(e.response?.data?.error || e.message);
    } finally {
      setSaving(false);
    }
  };

  const runTest = async () => {
    if (!isEdit) {
      toast.info('Save the template first, then send a test.');
      return;
    }
    if (!testTo.trim()) {
      toast.error('Enter a recipient (phone number or PSID/IGSID)');
      return;
    }
    setTesting(true);
    try {
      const out = await testSendMessageTemplate(template.id, { to: testTo.trim() });
      toast.success(
        out.log?.status === 'scaffolded'
          ? 'Logged in scaffold mode — channel not yet configured.'
          : 'Test send recorded — check the Log tab.',
        { title: 'Test sent' },
      );
    } catch (e) {
      toast.error(e.response?.data?.error || e.message);
    } finally {
      setTesting(false);
    }
  };

  const channelInfo = CHANNELS.find((c) => c.id === form.channel);

  return (
    <div className="fixed inset-0 z-50 flex">
      <div className="absolute inset-0 bg-slate-950/40 backdrop-blur-sm" onClick={onClose} />
      <div className="relative ml-auto flex h-full w-full max-w-2xl flex-col border-l border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-950">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4 dark:border-slate-800">
          <div className="text-lg font-bold text-slate-900 dark:text-white">
            {isEdit ? 'Edit template' : 'New template'}
          </div>
          <button onClick={onClose} className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800">
            ×
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto px-5 py-5">
          <Field label="Template name">
            <input
              value={form.name}
              onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
              placeholder="e.g. Order shipped (WhatsApp)"
              className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            />
          </Field>

          <div className="grid grid-cols-2 gap-3">
            <Field label="Channel">
              <select
                value={form.channel}
                onChange={(e) => setForm((f) => ({ ...f, channel: e.target.value }))}
                className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
              >
                {CHANNELS.map((c) => (
                  <option key={c.id} value={c.id}>{c.label}</option>
                ))}
              </select>
            </Field>
            <Field label="Trigger kind">
              <select
                value={form.kind}
                onChange={(e) => setForm((f) => ({ ...f, kind: e.target.value }))}
                className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
              >
                {KINDS.map((k) => (
                  <option key={k.value} value={k.value}>{k.label}</option>
                ))}
              </select>
            </Field>
          </div>

          <Field label="Message body">
            <textarea
              value={form.body}
              onChange={(e) => setForm((f) => ({ ...f, body: e.target.value }))}
              rows={8}
              placeholder="Hi {{customerFirstName}}, your order #{{orderNumber}} is on the way!"
              className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            />
            <p className="mt-1 text-[11px] text-slate-500">
              {form.body.length} characters
              {form.channel === 'sms' && form.body.length > 160 && (
                <span className="ml-1 text-amber-600 dark:text-amber-400">
                  · {Math.ceil(form.body.length / 160)} SMS segments
                </span>
              )}
              {' · '}
              Available merge vars:{' '}
              <code className="rounded bg-slate-100 px-1 text-[10px] dark:bg-slate-800">
                {'{{customerFirstName}}'}
              </code>{' '}
              <code className="rounded bg-slate-100 px-1 text-[10px] dark:bg-slate-800">
                {'{{orderNumber}}'}
              </code>{' '}
              <code className="rounded bg-slate-100 px-1 text-[10px] dark:bg-slate-800">
                {'{{orderTotal}}'}
              </code>{' '}
              <code className="rounded bg-slate-100 px-1 text-[10px] dark:bg-slate-800">
                {'{{companyName}}'}
              </code>{' '}
              <code className="rounded bg-slate-100 px-1 text-[10px] dark:bg-slate-800">
                {'{{productName}}'}
              </code>
            </p>
          </Field>

          <div className="flex items-center justify-between rounded-xl border border-slate-200 p-3 dark:border-slate-800">
            <div className="text-sm text-slate-700 dark:text-slate-300">
              Active — disable to stop automations from using this template
            </div>
            <Toggle
              on={form.isActive}
              onChange={(v) => setForm((f) => ({ ...f, isActive: v }))}
            />
          </div>

          {/* Test send — only meaningful for saved templates so the server
              has a real id to look up the channel on. */}
          {isEdit && (
            <div className="rounded-xl border border-amber-200 bg-amber-50/50 p-3 dark:border-amber-900/60 dark:bg-amber-950/20">
              <div className="mb-2 flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-amber-700 dark:text-amber-400">
                <TestTube2 size={11} />
                Test send
              </div>
              <div className="flex items-end gap-2">
                <Field label={`Recipient (${channelInfo?.label || form.channel})`}>
                  <input
                    value={testTo}
                    onChange={(e) => setTestTo(e.target.value)}
                    placeholder={
                      form.channel === 'sms' || form.channel === 'whatsapp'
                        ? '+8801xxxxxxxxx'
                        : form.channel === 'facebook'
                          ? 'Page-scoped user id (PSID)'
                          : 'IG-scoped user id (IGSID)'
                    }
                    className="h-9 w-full rounded-lg border border-amber-200 bg-white px-3 text-sm dark:border-amber-900/60 dark:bg-slate-900 dark:text-slate-100"
                  />
                </Field>
                <button
                  onClick={runTest}
                  disabled={testing}
                  className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg bg-amber-500 px-3 text-xs font-semibold text-white shadow-sm hover:bg-amber-600 disabled:opacity-60"
                >
                  {testing ? <Spinner size={12} /> : <Send size={12} />}
                  Send test
                </button>
              </div>
            </div>
          )}
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-slate-200 px-5 py-3 dark:border-slate-800">
          <button
            onClick={onClose}
            className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            Cancel
          </button>
          <button
            onClick={save}
            disabled={saving}
            className="inline-flex items-center gap-1.5 rounded-lg bg-gradient-to-br from-emerald-500 to-teal-600 px-4 py-2 text-xs font-semibold text-white shadow-sm shadow-emerald-500/30 disabled:opacity-60"
          >
            {saving ? <Spinner size={13} /> : <Save size={13} />}
            {isEdit ? 'Save changes' : 'Create template'}
          </button>
        </div>
      </div>
    </div>
  );
}

// ─── Compose tab ───────────────────────────────────────────────────────
function ComposeTab() {
  const toast = useToast();
  const [channel, setChannel] = useState('sms');
  const [to, setTo] = useState('');
  const [country, setCountry] = useState(DEFAULT_COUNTRY_ISO);
  const [body, setBody] = useState('');
  // Fetch ALL templates once instead of filtering server-side per
  // channel. Lets us show a channel-aware empty state ("you have 3
  // WhatsApp templates — switch channel?") without an extra request
  // every time the channel chip flips.
  const [allTemplates, setAllTemplates] = useState([]);
  const [templatesLoading, setTemplatesLoading] = useState(true);
  const [templateId, setTemplateId] = useState('');
  const [sending, setSending] = useState(false);

  const reloadTemplates = () => {
    setTemplatesLoading(true);
    fetchMessageTemplates()
      .then((r) => setAllTemplates(r.items || []))
      .catch(() => setAllTemplates([]))
      .finally(() => setTemplatesLoading(false));
  };

  useEffect(() => {
    reloadTemplates();
  }, []);

  useEffect(() => {
    // Reset the picked template when the user flips channel — a
    // WhatsApp template id wouldn't make sense once they switch to SMS.
    setTemplateId('');
  }, [channel]);

  // Active-and-matching-channel templates power the dropdown.
  const templates = useMemo(
    () =>
      allTemplates.filter((t) => t.channel === channel && t.isActive),
    [allTemplates, channel],
  );

  // Active counts per channel so the empty state can suggest a swap.
  const countByChannel = useMemo(() => {
    const c = { sms: 0, whatsapp: 0, facebook: 0, instagram: 0 };
    for (const t of allTemplates) {
      if (t.isActive && c[t.channel] !== undefined) c[t.channel] += 1;
    }
    return c;
  }, [allTemplates]);

  const pickTemplate = (id) => {
    setTemplateId(id);
    const t = templates.find((x) => x.id === id);
    if (t) setBody(t.body);
  };

  const send = async () => {
    // For SMS / WhatsApp the operator supplies a national number + we
    // combine with the chosen country into E.164. For FB / IG the raw
    // PSID / IGSID is what the API needs, so pass through unchanged.
    const isPhoneChannel = channel === 'sms' || channel === 'whatsapp';
    const recipient = isPhoneChannel
      ? combineE164(country, to)
      : to.trim();
    if (!recipient || !body.trim()) {
      toast.error('Recipient and message body are required');
      return;
    }
    setSending(true);
    try {
      const out = await sendMessageManual({
        channel,
        to: recipient,
        body,
        templateId: templateId || undefined,
      });
      toast.success(
        out.log?.status === 'scaffolded'
          ? 'Logged in scaffold mode — channel not yet configured.'
          : 'Message sent — check the Log tab.',
        { title: 'Send recorded' },
      );
      setBody('');
      setTo('');
      setTemplateId('');
    } catch (e) {
      toast.error(e.response?.data?.error || e.message);
    } finally {
      setSending(false);
    }
  };

  const channelInfo = CHANNELS.find((c) => c.id === channel);
  const Icon = channelInfo?.icon || MessageSquare;

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
      <div className="space-y-3 rounded-2xl border border-slate-200 bg-white/40 p-4 dark:border-slate-800 dark:bg-slate-900/40">
        <div className="flex items-center gap-2">
          <Icon size={16} className="text-slate-500" />
          <h3 className="text-sm font-bold text-slate-900 dark:text-white">
            Compose
          </h3>
        </div>

        <Field label="Channel">
          <div className="flex flex-wrap gap-1.5">
            {CHANNELS.map((c) => {
              const CI = c.icon;
              const count = countByChannel[c.id] || 0;
              return (
                <button
                  key={c.id}
                  onClick={() => setChannel(c.id)}
                  className={clsx(
                    'inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-semibold',
                    channel === c.id
                      ? 'border-emerald-300 bg-emerald-50 text-emerald-700 dark:border-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800',
                  )}
                  title={`${count} template${count === 1 ? '' : 's'} for ${c.label}`}
                >
                  <CI size={12} />
                  {c.label}
                  {count > 0 && (
                    <span
                      className={clsx(
                        'ml-0.5 inline-flex h-4 min-w-4 items-center justify-center rounded-full px-1 text-[10px] font-bold',
                        channel === c.id
                          ? 'bg-emerald-600 text-white'
                          : 'bg-slate-200 text-slate-700 dark:bg-slate-700 dark:text-slate-200',
                      )}
                    >
                      {count}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </Field>

        <Field label={`Recipient (${channelInfo?.label || channel})`}>
          {channel === 'sms' || channel === 'whatsapp' ? (
            <CountryPhoneInput
              country={country}
              number={to}
              onCountryChange={setCountry}
              onNumberChange={setTo}
              placeholder="1712345678"
            />
          ) : (
            <input
              value={to}
              onChange={(e) => setTo(e.target.value)}
              placeholder={
                channel === 'facebook'
                  ? 'PSID (page-scoped user id)'
                  : 'IGSID (IG-scoped user id)'
              }
              className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            />
          )}
        </Field>

        <Field label={`Use a template (optional) · ${templates.length} for ${channelInfo?.label || channel}`}>
          <select
            value={templateId}
            onChange={(e) => pickTemplate(e.target.value)}
            disabled={templatesLoading}
            className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm disabled:opacity-60 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
          >
            <option value="">
              {templatesLoading
                ? 'Loading templates…'
                : templates.length === 0
                  ? `— No ${channelInfo?.label || channel} templates yet —`
                  : '— Compose from scratch —'}
            </option>
            {templates.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
                {t.kind && t.kind !== 'custom' ? ` · ${t.kind}` : ''}
              </option>
            ))}
          </select>
          {!templatesLoading && templates.length === 0 && (
            <TemplateEmptyHint
              channel={channel}
              channelLabel={channelInfo?.label || channel}
              countByChannel={countByChannel}
              onSwitch={setChannel}
            />
          )}
        </Field>

        <Field label="Message body">
          <textarea
            value={body}
            onChange={(e) => setBody(e.target.value)}
            rows={8}
            placeholder="Type your message…"
            className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
          />
          <p className="mt-1 text-[11px] text-slate-500">
            {body.length} characters
            {channel === 'sms' && body.length > 160 && (
              <span className="ml-1 text-amber-600 dark:text-amber-400">
                · {Math.ceil(body.length / 160)} SMS segments
              </span>
            )}
          </p>
        </Field>

        <button
          onClick={send}
          disabled={sending}
          className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-br from-emerald-500 to-teal-600 px-4 py-2 text-xs font-semibold text-white shadow-sm shadow-emerald-500/30 disabled:opacity-60"
        >
          {sending ? <Spinner size={13} /> : <Send size={13} />}
          Send {channelInfo?.label || channel}
        </button>
      </div>

      <div className="rounded-2xl border border-slate-200 bg-white/40 p-4 dark:border-slate-800 dark:bg-slate-900/40">
        <h3 className="mb-3 text-sm font-bold text-slate-900 dark:text-white">
          Preview
        </h3>
        <div className="rounded-xl border border-slate-200 bg-white p-4 text-sm leading-relaxed text-slate-800 shadow-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200">
          {body ? (
            <pre className="whitespace-pre-wrap font-sans">{body}</pre>
          ) : (
            <p className="italic text-slate-400">Message preview appears here.</p>
          )}
        </div>
        <p className="mt-2 text-[11px] text-slate-500">
          Merge tokens like <code className="rounded bg-slate-100 px-1 dark:bg-slate-800">{'{{customerFirstName}}'}</code> are
          left as-is in this preview and resolved when the message is sent.
        </p>
      </div>
    </div>
  );
}

// ─── Log tab ───────────────────────────────────────────────────────────
function LogTab() {
  const toast = useToast();
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [channel, setChannel] = useState('all');
  const [status, setStatus] = useState('all');
  const [page, setPage] = useState(1);
  const [openId, setOpenId] = useState(null);

  const load = async () => {
    setLoading(true);
    try {
      const params = {};
      if (channel !== 'all') params.channel = channel;
      if (status !== 'all') params.status = status;
      const out = await fetchMessageLog(params);
      setItems(out.items || []);
    } catch (e) {
      toast.error(e.response?.data?.error || e.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [channel, status]);

  useEffect(() => setPage(1), [channel, status]);

  const { pageRows, totalPages } = useMemo(
    () => paginate(items, page, DEFAULT_PAGE_SIZE),
    [items, page],
  );

  const channelTabs = [
    { id: 'all', label: 'All', count: items.length },
    ...CHANNELS.map((c) => ({
      id: c.id,
      label: c.label,
      count: items.filter((m) => m.channel === c.id).length,
    })),
  ];

  const statusOptions = [
    { value: 'all', label: 'All statuses' },
    { value: 'sent', label: 'Sent' },
    { value: 'delivered', label: 'Delivered' },
    { value: 'scaffolded', label: 'Scaffolded' },
    { value: 'queued', label: 'Queued' },
    { value: 'failed', label: 'Failed' },
  ];

  return (
    <>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <select
          value={status}
          onChange={(e) => setStatus(e.target.value)}
          className="h-9 rounded-xl border border-slate-200 bg-white px-3 text-xs font-medium dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
        >
          {statusOptions.map((o) => (
            <option key={o.value} value={o.value}>{o.label}</option>
          ))}
        </select>
        <button
          onClick={load}
          className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
        >
          <RefreshCw size={12} />
          Refresh
        </button>
      </div>

      <StatusTabs tabs={channelTabs} active={channel} onChange={setChannel} />

      {loading ? (
        <div className="space-y-2">
          {Array.from({ length: 8 }).map((_, i) => (
            <Skeleton key={i} height="h-12" />
          ))}
        </div>
      ) : pageRows.length === 0 ? (
        <EmptyState
          icon={MessageSquare}
          title="No messages logged"
          message="Sends will appear here. Even scaffold-mode sends are recorded so you can audit them before going live."
        />
      ) : (
        <div className="glass overflow-hidden rounded-2xl shadow-sm">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[800px] text-sm">
              <thead className="border-b border-slate-200/70 text-left text-[11px] uppercase tracking-wider text-slate-500 dark:border-slate-800/70 dark:text-slate-400">
                <tr>
                  <th className="px-4 py-3">When</th>
                  <th className="px-4 py-3">Channel</th>
                  <th className="px-4 py-3">Recipient</th>
                  <th className="px-4 py-3">Preview</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {pageRows.map((m) => (
                  <tr
                    key={m.id}
                    onClick={() => setOpenId(m.id)}
                    className="cursor-pointer border-b border-slate-100/60 transition last:border-0 hover:bg-slate-50/40 dark:border-slate-800/40 dark:hover:bg-slate-800/30"
                  >
                    <td className="px-4 py-3 text-xs text-slate-500">
                      {new Date(m.createdAt).toLocaleString()}
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={clsx(
                          'inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[10px] font-semibold ring-1',
                          CHANNEL_TONE[m.channel],
                        )}
                      >
                        {CHANNELS.find((c) => c.id === m.channel)?.label || m.channel}
                      </span>
                    </td>
                    <td className="px-4 py-3 font-mono text-xs text-slate-700 dark:text-slate-300">
                      {m.recipient || '—'}
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-600 dark:text-slate-400">
                      <div className="max-w-md truncate">{m.body}</div>
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={clsx(
                          'inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-bold ring-1',
                          STATUS_TONE[m.status] || STATUS_TONE.queued,
                        )}
                      >
                        {m.status}
                      </span>
                    </td>
                    <td
                      className="px-4 py-3 text-right"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <button
                        onClick={() => setOpenId(m.id)}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2 py-1 text-[11px] text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                      >
                        View <ChevronRight size={11} />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <Pagination
        page={page}
        totalPages={totalPages}
        totalCount={items.length}
        label="messages"
        onChange={setPage}
      />

      {openId && (
        <LogDetail
          logId={openId}
          onClose={() => setOpenId(null)}
          onResent={() => {
            setOpenId(null);
            load();
          }}
        />
      )}
    </>
  );
}

function LogDetail({ logId, onClose, onResent }) {
  const toast = useToast();
  const [entry, setEntry] = useState(null);
  const [editing, setEditing] = useState(false);
  const [overrideTo, setOverrideTo] = useState('');
  const [overrideBody, setOverrideBody] = useState('');
  const [resending, setResending] = useState(false);

  useEffect(() => {
    fetchMessageLogEntry(logId)
      .then((e) => {
        setEntry(e);
        setOverrideTo(e.recipient || '');
        setOverrideBody(e.body || '');
      })
      .catch((e) => toast.error(e.response?.data?.error || e.message));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [logId]);

  const resend = async () => {
    setResending(true);
    try {
      await resendMessageLog(logId, {
        to: overrideTo,
        body: overrideBody,
      });
      toast.success('Re-sent — new log entry created');
      onResent?.();
    } catch (e) {
      toast.error(e.response?.data?.error || e.message);
    } finally {
      setResending(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex">
      <div className="absolute inset-0 bg-slate-950/40 backdrop-blur-sm" onClick={onClose} />
      <div className="relative ml-auto flex h-full w-full max-w-xl flex-col border-l border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-950">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4 dark:border-slate-800">
          <div className="text-lg font-bold text-slate-900 dark:text-white">
            Message detail
          </div>
          <button onClick={onClose} className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800">×</button>
        </div>
        <div className="flex-1 space-y-4 overflow-y-auto px-5 py-5">
          {!entry ? (
            <Spinner.Block label="Loading…" />
          ) : (
            <>
              <DefRow label="When" value={new Date(entry.createdAt).toLocaleString()} />
              <DefRow
                label="Channel"
                value={
                  <span
                    className={clsx(
                      'inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[10px] font-semibold ring-1',
                      CHANNEL_TONE[entry.channel],
                    )}
                  >
                    {CHANNELS.find((c) => c.id === entry.channel)?.label || entry.channel}
                  </span>
                }
              />
              <DefRow label="Recipient" value={<code className="font-mono">{entry.recipient}</code>} />
              {entry.recipientName && <DefRow label="Name" value={entry.recipientName} />}
              <DefRow
                label="Status"
                value={
                  <span
                    className={clsx(
                      'inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-bold ring-1',
                      STATUS_TONE[entry.status] || STATUS_TONE.queued,
                    )}
                  >
                    {entry.status}
                  </span>
                }
              />
              <DefRow label="Triggered by" value={entry.triggeredBy} />
              {entry.sentBy?.name && (
                <DefRow label="Sent by" value={entry.sentBy.name} />
              )}
              {entry.error && (
                <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300">
                  {entry.error}
                </div>
              )}
              <div>
                <div className="mb-1 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                  Body
                </div>
                {editing ? (
                  <textarea
                    value={overrideBody}
                    onChange={(e) => setOverrideBody(e.target.value)}
                    rows={8}
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                  />
                ) : (
                  <pre className="whitespace-pre-wrap rounded-xl border border-slate-200 bg-white p-3 font-sans text-sm text-slate-800 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200">
                    {entry.body}
                  </pre>
                )}
              </div>
              {editing && (
                <Field label="Recipient (override)">
                  <input
                    value={overrideTo}
                    onChange={(e) => setOverrideTo(e.target.value)}
                    className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                  />
                </Field>
              )}
            </>
          )}
        </div>
        {entry && (
          <div className="flex items-center justify-end gap-2 border-t border-slate-200 px-5 py-3 dark:border-slate-800">
            <button
              onClick={() => setEditing((v) => !v)}
              className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              {editing ? 'Cancel edit' : 'Edit before resend'}
            </button>
            <button
              onClick={resend}
              disabled={resending}
              className="inline-flex items-center gap-1.5 rounded-lg bg-gradient-to-br from-emerald-500 to-teal-600 px-4 py-2 text-xs font-semibold text-white shadow-sm shadow-emerald-500/30 disabled:opacity-60"
            >
              {resending ? <Spinner size={13} /> : <Send size={13} />}
              Resend
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

function DefRow({ label, value }) {
  return (
    <div className="flex items-start justify-between gap-3">
      <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
        {label}
      </div>
      <div className="text-right text-sm text-slate-800 dark:text-slate-200">
        {value}
      </div>
    </div>
  );
}

// ─── Shared helpers ────────────────────────────────────────────────────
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

function Toggle({ on, onChange }) {
  return (
    <button
      type="button"
      onClick={() => onChange(!on)}
      className={clsx(
        'relative h-5 w-9 shrink-0 rounded-full transition',
        on ? 'bg-emerald-500' : 'bg-slate-300 dark:bg-slate-700',
      )}
    >
      <span
        className={clsx(
          'absolute top-0.5 h-4 w-4 rounded-full bg-white shadow transition',
          on ? 'left-[18px]' : 'left-0.5',
        )}
      />
    </button>
  );
}

// Shown under the Compose tab's template dropdown when the active
// channel has no templates yet. Tells the operator what's available on
// other channels and offers one-click switches so they don't have to
// hunt for the channel chips above.
function TemplateEmptyHint({ channel, channelLabel, countByChannel, onSwitch }) {
  const otherChannels = CHANNELS.filter(
    (c) => c.id !== channel && (countByChannel[c.id] || 0) > 0,
  );
  const totalElsewhere = otherChannels.reduce(
    (sum, c) => sum + (countByChannel[c.id] || 0),
    0,
  );
  return (
    <div className="mt-1.5 rounded-lg border border-dashed border-slate-300 bg-slate-50/60 px-3 py-2 text-[11px] text-slate-600 dark:border-slate-700 dark:bg-slate-900/40 dark:text-slate-400">
      {totalElsewhere === 0 ? (
        <>
          You don't have any active templates yet. Go to the{' '}
          <strong>Templates</strong> tab to create one, or click{' '}
          <strong>Generate starter templates</strong> there to auto-fill a
          starter set across all four channels.
        </>
      ) : (
        <>
          No active <strong>{channelLabel}</strong> templates yet —{' '}
          {totalElsewhere} live on other channel
          {totalElsewhere === 1 ? '' : 's'}. Switch to:{' '}
          {otherChannels.map((c, i) => (
            <span key={c.id}>
              {i > 0 && ', '}
              <button
                type="button"
                onClick={() => onSwitch(c.id)}
                className="font-semibold text-emerald-700 underline-offset-2 hover:underline dark:text-emerald-300"
              >
                {c.label} ({countByChannel[c.id]})
              </button>
            </span>
          ))}
          .
        </>
      )}
    </div>
  );
}

function EmptyState({ icon: Icon, title, message }) {
  return (
    <div className="rounded-2xl border border-dashed border-slate-300 bg-white/40 p-10 text-center dark:border-slate-700 dark:bg-slate-900/30">
      <Icon size={32} className="mx-auto mb-2 text-slate-400" />
      <div className="text-sm font-medium text-slate-700 dark:text-slate-300">
        {title}
      </div>
      <p className="mt-1 text-xs text-slate-500">{message}</p>
    </div>
  );
}
