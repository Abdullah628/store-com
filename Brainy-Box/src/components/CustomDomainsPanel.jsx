import { useEffect, useState } from 'react';
import {
  Globe,
  Plus,
  CheckCircle2,
  AlertTriangle,
  Clock,
  RefreshCw,
  Trash2,
  Copy,
  Check,
} from 'lucide-react';
import Spinner from './Spinner.jsx';
import { useToast } from './Toast.jsx';
import {
  fetchCustomDomains,
  addCustomDomain,
  verifyCustomDomain,
  removeCustomDomain,
} from '../api/client.js';

// Connect-your-own-domain panel. The merchant types a domain, we show the
// exact DNS records to add (CNAME → our edge, TXT → ownership proof), they
// add them at their registrar and hit "Verify". Once verified, the storefront
// serves on that domain (TLS is handled at the edge / Cloudflare).
//
// Drop into the Storefront settings page.
export default function CustomDomainsPanel() {
  const [domains, setDomains] = useState([]);
  const [loading, setLoading] = useState(true);
  const [hostname, setHostname] = useState('');
  const [adding, setAdding] = useState(false);
  const toast = useToast();

  async function load() {
    try {
      const data = await fetchCustomDomains();
      setDomains(data.items || []);
    } catch (err) {
      toast.error(err.response?.data?.error || 'Failed to load domains.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function handleAdd(e) {
    e.preventDefault();
    const h = hostname.trim();
    if (!h) return;
    setAdding(true);
    try {
      await addCustomDomain(h);
      setHostname('');
      toast.success('Domain added — add the DNS records below, then verify.');
      await load();
    } catch (err) {
      toast.error(err.response?.data?.error || 'Could not add that domain.');
    } finally {
      setAdding(false);
    }
  }

  return (
    <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-700 dark:bg-slate-900">
      <div className="flex items-start gap-3">
        <span className="flex h-10 w-10 items-center justify-center rounded-md bg-sky-50 text-sky-600 dark:bg-sky-900/30 dark:text-sky-400">
          <Globe size={18} />
        </span>
        <div>
          <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
            Custom domain
          </h3>
          <p className="mt-0.5 text-xs text-slate-500">
            Serve your storefront on your own domain (e.g. mystore.com). Add the
            domain, point the DNS records at us, then verify.
          </p>
        </div>
      </div>

      {/* Add form */}
      <form onSubmit={handleAdd} className="mt-4 flex gap-2">
        <input
          type="text"
          value={hostname}
          onChange={(e) => setHostname(e.target.value)}
          placeholder="mystore.com"
          className="flex-1 rounded-md border border-slate-300 bg-white px-3 py-2 text-sm focus:border-sky-500 focus:outline-none focus:ring-1 focus:ring-sky-500 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100"
        />
        <button
          type="submit"
          disabled={adding || !hostname.trim()}
          className="inline-flex shrink-0 items-center gap-2 rounded-md bg-sky-600 px-4 py-2 text-sm font-semibold text-white hover:bg-sky-700 disabled:opacity-50"
        >
          {adding ? <Spinner size={14} /> : <Plus size={14} />}
          Add domain
        </button>
      </form>

      {/* Domain list */}
      <div className="mt-4 space-y-3">
        {loading ? (
          <div className="flex items-center gap-2 py-3 text-sm text-slate-500">
            <Spinner size={14} /> Loading domains…
          </div>
        ) : domains.length === 0 ? (
          <p className="rounded-md border border-dashed border-slate-300 px-3 py-6 text-center text-xs text-slate-400 dark:border-slate-700">
            No custom domains yet. Add one above to get started.
          </p>
        ) : (
          domains.map((d) => (
            <DomainRow key={d.id} domain={d} onChanged={load} />
          ))
        )}
      </div>
    </section>
  );
}

function DomainRow({ domain, onChanged }) {
  const [verifying, setVerifying] = useState(false);
  const [removing, setRemoving] = useState(false);
  const toast = useToast();

  async function handleVerify() {
    setVerifying(true);
    try {
      const updated = await verifyCustomDomain(domain.id);
      if (updated.status === 'verified') {
        toast.success(`${domain.hostname} is verified and live!`);
      } else {
        toast.error(updated.lastError || 'Not verified yet — check the records.');
      }
      onChanged();
    } catch (err) {
      toast.error(err.response?.data?.error || 'Verification failed.');
    } finally {
      setVerifying(false);
    }
  }

  async function handleRemove() {
    if (!window.confirm(`Remove ${domain.hostname}? The storefront will stop serving on it.`)) {
      return;
    }
    setRemoving(true);
    try {
      await removeCustomDomain(domain.id);
      toast.success('Domain removed.');
      onChanged();
    } catch (err) {
      toast.error(err.response?.data?.error || 'Could not remove.');
    } finally {
      setRemoving(false);
    }
  }

  return (
    <div className="rounded-lg border border-slate-200 p-3 dark:border-slate-700">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <StatusIcon status={domain.status} />
          <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            {domain.hostname}
          </span>
          {domain.isPrimary && (
            <span className="rounded-full bg-sky-50 px-2 py-0.5 text-[10px] font-semibold text-sky-700 dark:bg-sky-900/30 dark:text-sky-300">
              Primary
            </span>
          )}
          <StatusBadge status={domain.status} />
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleVerify}
            disabled={verifying}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 px-3 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-600 dark:text-slate-200"
          >
            {verifying ? <Spinner size={11} /> : <RefreshCw size={11} />}
            {domain.status === 'verified' ? 'Re-check' : 'Verify'}
          </button>
          <button
            type="button"
            onClick={handleRemove}
            disabled={removing}
            className="text-slate-400 hover:text-rose-500 disabled:opacity-50"
            aria-label="Remove domain"
          >
            <Trash2 size={15} />
          </button>
        </div>
      </div>

      {domain.status === 'failed' && domain.lastError && (
        <div className="mt-2 flex items-start gap-2 rounded-md bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:bg-rose-900/30 dark:text-rose-300">
          <AlertTriangle size={13} className="mt-0.5 shrink-0" />
          <span>{domain.lastError}</span>
        </div>
      )}

      {/* DNS records to add — always shown until verified so the merchant can
          copy them; kept visible after (collapsed feel) for reference. */}
      {domain.status !== 'verified' && (
        <div className="mt-3 space-y-2">
          <p className="text-[11px] font-medium text-slate-500">
            Add these two records at your DNS provider, then click Verify:
          </p>
          <DnsRecord record={domain.instructions?.cname} />
          <DnsRecord record={domain.instructions?.txt} />
          <p className="text-[10px] text-slate-400">
            DNS changes can take a few minutes (sometimes longer) to take effect.
          </p>
        </div>
      )}
    </div>
  );
}

function DnsRecord({ record }) {
  if (!record) return null;
  return (
    <div className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 rounded-md bg-slate-50 p-2.5 text-xs dark:bg-slate-800/60 sm:grid-cols-[60px_120px_1fr]">
      <Field label="Type" value={record.type} />
      <Field label="Name" value={record.name} copyable />
      <Field label="Value" value={record.value} copyable />
    </div>
  );
}

function Field({ label, value, copyable }) {
  const [copied, setCopied] = useState(false);
  function copy() {
    navigator.clipboard?.writeText(value).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    });
  }
  return (
    <div className="min-w-0">
      <div className="text-[9px] font-semibold uppercase tracking-wider text-slate-400">
        {label}
      </div>
      <div className="flex items-center gap-1">
        <code className="truncate font-mono text-[11px] text-slate-700 dark:text-slate-200">
          {value}
        </code>
        {copyable && (
          <button
            type="button"
            onClick={copy}
            className="shrink-0 text-slate-400 hover:text-slate-600"
            aria-label={`Copy ${label}`}
          >
            {copied ? <Check size={11} className="text-emerald-500" /> : <Copy size={11} />}
          </button>
        )}
      </div>
    </div>
  );
}

function StatusIcon({ status }) {
  if (status === 'verified') return <CheckCircle2 size={16} className="text-emerald-600" />;
  if (status === 'failed') return <AlertTriangle size={16} className="text-rose-500" />;
  return <Clock size={16} className="text-amber-500" />;
}

function StatusBadge({ status }) {
  const map = {
    verified: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-300',
    failed: 'bg-rose-50 text-rose-700 dark:bg-rose-900/30 dark:text-rose-300',
    pending: 'bg-amber-50 text-amber-700 dark:bg-amber-900/30 dark:text-amber-300',
  };
  const label = { verified: 'Verified', failed: 'Not verified', pending: 'Pending' };
  return (
    <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${map[status] || map.pending}`}>
      {label[status] || 'Pending'}
    </span>
  );
}
