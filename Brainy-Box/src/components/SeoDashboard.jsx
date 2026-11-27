import { useEffect, useState } from 'react';
import {
  Sparkles,
  Gauge,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  ExternalLink,
  Save,
  RefreshCw,
  ChevronDown,
  Clock,
  HardDrive,
  Wrench,
} from 'lucide-react';
import {
  fetchSeoOverview,
  savePageSeo,
  suggestPageSeo,
  fetchSeoSpeed,
  analyzeSeoSpeed,
} from '../api/client.js';
import Spinner from './Spinner.jsx';
import { useToast } from './Toast.jsx';

/**
 * SEO dashboard. Shows every storefront page's SEO status, an AI
 * suggest/apply flow per page (button-triggered, never automatic —
 * AI costs money), and a PageSpeed Insights performance check.
 */
export default function SeoDashboard() {
  const toast = useToast();
  const [overview, setOverview] = useState(null);
  const [loading, setLoading] = useState(true);
  const [drafts, setDrafts] = useState({}); // slug -> { title, description, keywords }

  async function load() {
    setLoading(true);
    try {
      const data = await fetchSeoOverview();
      setOverview(data);
      const d = {};
      for (const item of data.items) {
        d[item.slug] = { ...item.seo };
      }
      setDrafts(d);
    } catch (err) {
      toast.error(err.response?.data?.error || 'Could not load SEO data.');
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (loading) {
    return (
      <div className="flex justify-center py-16">
        <Spinner />
      </div>
    );
  }
  if (!overview) return null;

  const { items, summary, aiProvider, seoLocation } = overview;

  function setDraft(slug, patch) {
    setDrafts((d) => ({ ...d, [slug]: { ...d[slug], ...patch } }));
  }

  return (
    <div className="space-y-5 pb-12">
      {/* Health summary */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <StatCard label="Pages" value={summary.total} tone="slate" />
        <StatCard label="Complete" value={summary.complete} tone="emerald" />
        <StatCard label="Partial" value={summary.partial} tone="amber" />
        <StatCard label="Missing" value={summary.missing} tone="rose" />
      </div>

      {/* AI provider status */}
      <div className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-200 bg-white/50 px-4 py-3 text-xs dark:border-slate-700 dark:bg-slate-900/40">
        <Sparkles size={14} className="text-emerald-600" />
        {aiProvider ? (
          <span className="text-slate-600 dark:text-slate-300">
            AI suggestions powered by{' '}
            <strong className="capitalize">{aiProvider}</strong>
            {seoLocation ? ` · tuned for ${seoLocation}` : ''}
          </span>
        ) : (
          <span className="text-slate-500">
            No AI key configured — add one in{' '}
            <a href="/settings" className="font-semibold text-emerald-700 hover:underline">
              Settings → AI
            </a>{' '}
            to enable suggestions.
          </span>
        )}
      </div>

      {/* Performance */}
      <SpeedPanel defaultUrl={overview.storefrontBaseUrl} aiEnabled={!!aiProvider} />

      {/* Per-page SEO */}
      <div className="space-y-3">
        <h3 className="text-sm font-bold text-slate-800 dark:text-slate-100">
          Page SEO
        </h3>
        {items.map((item) => (
          <PageSeoCard
            key={item.slug}
            item={item}
            draft={drafts[item.slug]}
            aiEnabled={!!aiProvider}
            onChange={(patch) => setDraft(item.slug, patch)}
            onSaved={() => load()}
          />
        ))}
      </div>
    </div>
  );
}

function StatCard({ label, value, tone }) {
  const tones = {
    slate: 'text-slate-700 dark:text-slate-200',
    emerald: 'text-emerald-600',
    amber: 'text-amber-600',
    rose: 'text-rose-600',
  };
  return (
    <div className="rounded-xl border border-slate-200 bg-white/50 px-4 py-3 dark:border-slate-700 dark:bg-slate-900/40">
      <div className={`text-2xl font-bold ${tones[tone]}`}>{value}</div>
      <div className="text-[11px] uppercase tracking-wide text-slate-400">{label}</div>
    </div>
  );
}

function StatusBadge({ status }) {
  const map = {
    complete: { Icon: CheckCircle2, cls: 'bg-emerald-100 text-emerald-700', label: 'Complete' },
    partial: { Icon: AlertTriangle, cls: 'bg-amber-100 text-amber-700', label: 'Partial' },
    missing: { Icon: XCircle, cls: 'bg-rose-100 text-rose-700', label: 'Missing' },
  };
  const { Icon, cls, label } = map[status] || map.missing;
  return (
    <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold ${cls}`}>
      <Icon size={11} /> {label}
    </span>
  );
}

function PageSeoCard({ item, draft, aiEnabled, onChange, onSaved }) {
  const toast = useToast();
  const [saving, setSaving] = useState(false);
  const [suggesting, setSuggesting] = useState(false);
  const [rationale, setRationale] = useState('');

  async function save() {
    setSaving(true);
    try {
      await savePageSeo(item.slug, draft);
      toast.success(`SEO saved for ${item.title}.`);
      onSaved();
    } catch (err) {
      toast.error(err.response?.data?.error || 'Save failed.');
    } finally {
      setSaving(false);
    }
  }

  async function suggest() {
    setSuggesting(true);
    setRationale('');
    try {
      const { suggestion } = await suggestPageSeo(item.slug);
      onChange({
        title: suggestion.title,
        description: suggestion.description,
        keywords: suggestion.keywords,
      });
      setRationale(suggestion.rationale || '');
      toast.success('AI suggestion ready — review and Save.');
    } catch (err) {
      toast.error(err.response?.data?.error || 'AI suggestion failed.');
    } finally {
      setSuggesting(false);
    }
  }

  return (
    <div className="rounded-xl border border-slate-200 bg-white/60 p-4 dark:border-slate-700 dark:bg-slate-900/40">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="text-sm font-semibold text-slate-800 dark:text-slate-100">
            {item.title}
          </span>
          <StatusBadge status={item.status} />
          <code className="text-[11px] text-slate-400">{item.routePath}</code>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={suggest}
            disabled={!aiEnabled || suggesting}
            title={aiEnabled ? 'Generate AI SEO suggestion' : 'Add an AI key in Settings → AI'}
            className="inline-flex items-center gap-1 rounded-md border border-emerald-300 bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-700 hover:bg-emerald-100 disabled:opacity-50 dark:border-emerald-800 dark:bg-emerald-950/30 dark:text-emerald-300"
          >
            {suggesting ? <Spinner size={11} /> : <Sparkles size={12} />}
            AI suggest
          </button>
          <button
            type="button"
            onClick={save}
            disabled={saving}
            className="inline-flex items-center gap-1 rounded-md bg-emerald-600 px-3 py-1 text-[11px] font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
          >
            {saving ? <Spinner size={11} /> : <Save size={12} />} Save
          </button>
        </div>
      </div>

      <div className="mt-3 space-y-2">
        <SeoField
          label="Meta title"
          value={draft?.title || ''}
          max={60}
          onChange={(v) => onChange({ title: v })}
        />
        <SeoField
          label="Meta description"
          value={draft?.description || ''}
          max={155}
          textarea
          onChange={(v) => onChange({ description: v })}
        />
        <SeoField
          label="Keywords"
          value={draft?.keywords || ''}
          onChange={(v) => onChange({ keywords: v })}
          hint="Comma-separated"
        />
        <label className="block">
          <span className="mb-0.5 flex items-center justify-between text-[11px] font-medium text-slate-500">
            <span>Custom JSON-LD markup · optional</span>
          </span>
          <textarea
            rows={4}
            value={draft?.customJsonLd || ''}
            onChange={(e) => onChange({ customJsonLd: e.target.value })}
            placeholder='Paste extra schema.org JSON-LD — added to this page&apos;s &lt;head&gt;. (Auto Product/FAQ/Org markup is already added.)'
            className="w-full rounded-md border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-[11px] outline-none focus:border-emerald-500 focus:ring-1 focus:ring-emerald-500 dark:border-slate-700 dark:bg-slate-900"
          />
          <span className="mt-0.5 block text-[10px] text-slate-400">
            Wrapped &lt;script&gt; tags are fine — validated as pure JSON on save.
          </span>
        </label>
        {rationale && (
          <p className="flex items-start gap-1.5 rounded-md bg-emerald-50 px-2.5 py-1.5 text-[11px] text-emerald-800 dark:bg-emerald-950/30 dark:text-emerald-300">
            <Sparkles size={12} className="mt-0.5 shrink-0" /> {rationale}
          </p>
        )}
      </div>
    </div>
  );
}

function SeoField({ label, value, onChange, max, textarea, hint }) {
  const over = max && value.length > max;
  const cls =
    'w-full rounded-md border bg-white px-2.5 py-1.5 text-xs outline-none focus:ring-1 dark:bg-slate-900 ' +
    (over
      ? 'border-amber-400 focus:border-amber-500 focus:ring-amber-500'
      : 'border-slate-200 focus:border-emerald-500 focus:ring-emerald-500 dark:border-slate-700');
  return (
    <label className="block">
      <span className="mb-0.5 flex items-center justify-between text-[11px] font-medium text-slate-500">
        <span>{label}{hint ? ` · ${hint}` : ''}</span>
        {max ? (
          <span className={over ? 'text-amber-600' : 'text-slate-400'}>
            {value.length}/{max}
          </span>
        ) : null}
      </span>
      {textarea ? (
        <textarea rows={2} value={value} onChange={(e) => onChange(e.target.value)} className={cls} />
      ) : (
        <input value={value} onChange={(e) => onChange(e.target.value)} className={cls} />
      )}
    </label>
  );
}

function SpeedPanel({ defaultUrl, aiEnabled }) {
  const toast = useToast();
  const [strategy, setStrategy] = useState('mobile');
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState(null);
  const [expanded, setExpanded] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);
  const [analysis, setAnalysis] = useState(null);

  async function run() {
    setLoading(true);
    setAnalysis(null);
    try {
      const data = await fetchSeoSpeed({ strategy });
      setResult(data);
      setExpanded(true);
    } catch (err) {
      toast.error(err.response?.data?.error || 'Speed test failed.');
    } finally {
      setLoading(false);
    }
  }

  async function analyze() {
    setAnalyzing(true);
    try {
      const { analysis: a } = await analyzeSeoSpeed(result);
      setAnalysis(a);
    } catch (err) {
      toast.error(err.response?.data?.error || 'AI analysis failed.');
    } finally {
      setAnalyzing(false);
    }
  }

  return (
    <div className="rounded-xl border border-slate-200 bg-white/60 p-4 dark:border-slate-700 dark:bg-slate-900/40">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="flex items-center gap-2 text-sm font-bold text-slate-800 dark:text-slate-100">
          <Gauge size={15} className="text-emerald-600" /> Performance & speed
        </h3>
        <div className="flex items-center gap-2">
          <div className="inline-flex overflow-hidden rounded-md border border-slate-300 text-[11px] dark:border-slate-600">
            {['mobile', 'desktop'].map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => setStrategy(s)}
                className={`px-2.5 py-1 font-medium capitalize ${
                  strategy === s ? 'bg-emerald-600 text-white' : 'text-slate-500'
                }`}
              >
                {s}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={run}
            disabled={loading || !defaultUrl}
            className="inline-flex items-center gap-1 rounded-md bg-slate-800 px-3 py-1 text-[11px] font-semibold text-white hover:bg-slate-700 disabled:opacity-50 dark:bg-slate-700"
          >
            {loading ? <Spinner size={11} /> : <RefreshCw size={12} />} Run test
          </button>
        </div>
      </div>

      {!defaultUrl && (
        <p className="mt-2 text-[11px] text-amber-600">
          No storefront URL configured (set STOREFRONT_URL / BASE_DOMAIN on the
          server) — speed testing is disabled until then.
        </p>
      )}

      {result && (
        <div className="mt-4 space-y-4">
          {/* Score rings — always visible */}
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <ScoreRing label="Performance" score={result.scores.performance} />
            <ScoreRing label="SEO" score={result.scores.seo} />
            <ScoreRing label="Accessibility" score={result.scores.accessibility} />
            <ScoreRing label="Best practices" score={result.scores.bestPractices} />
          </div>

          {/* AI analysis button + result */}
          <div className="rounded-lg border border-emerald-200 bg-emerald-50/60 p-3 dark:border-emerald-900/50 dark:bg-emerald-950/20">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold text-emerald-800 dark:text-emerald-300">
                What should I improve?
              </span>
              <button
                type="button"
                onClick={analyze}
                disabled={!aiEnabled || analyzing}
                title={aiEnabled ? 'Let AI interpret this report' : 'Add an AI key in Settings → AI'}
                className="inline-flex items-center gap-1 rounded-md bg-gradient-to-br from-emerald-500 to-teal-600 px-3 py-1 text-[11px] font-semibold text-white disabled:opacity-50"
              >
                {analyzing ? <Spinner size={11} /> : <Sparkles size={12} />}
                {analysis ? 'Re-analyze' : 'Analyze with AI'}
              </button>
            </div>
            {analysis && (
              <div className="mt-3 space-y-3">
                <div className="flex items-center gap-2">
                  <VerdictPill verdict={analysis.verdict} />
                  <p className="text-xs text-slate-700 dark:text-slate-200">
                    {analysis.summary}
                  </p>
                </div>
                <ul className="space-y-2">
                  {analysis.fixes.map((f, i) => (
                    <li
                      key={i}
                      className="rounded-md border border-slate-200 bg-white px-3 py-2 dark:border-slate-700 dark:bg-slate-900"
                    >
                      <div className="flex flex-wrap items-center gap-2">
                        <ImpactPill impact={f.impact} />
                        <span className="text-xs font-semibold text-slate-800 dark:text-slate-100">
                          {f.title}
                        </span>
                        <span
                          className={`rounded-full px-1.5 py-0.5 text-[9px] font-semibold uppercase ${
                            f.who === 'developer'
                              ? 'bg-sky-100 text-sky-700'
                              : 'bg-slate-100 text-slate-500 dark:bg-slate-800'
                          }`}
                        >
                          {f.who}
                        </span>
                      </div>
                      {f.detail && (
                        <p className="mt-1 text-[11px] leading-relaxed text-slate-500">
                          {f.detail}
                        </p>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>

          {/* Expandable full report */}
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            className="flex w-full items-center justify-between rounded-md border border-slate-200 px-3 py-2 text-xs font-medium text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800"
          >
            <span>Full report — metrics, opportunities & diagnostics</span>
            <ChevronDown
              size={15}
              className={`transition ${expanded ? 'rotate-180' : ''}`}
            />
          </button>

          {expanded && (
            <div className="space-y-4">
              {/* Core Web Vitals + lab metrics */}
              <div>
                <SectionLabel icon={Clock}>Lab metrics</SectionLabel>
                <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-3">
                  {Object.entries(result.metrics)
                    .filter(([, v]) => v?.value)
                    .map(([k, v]) => (
                      <MetricChip
                        key={k}
                        label={labelize(k)}
                        value={v.value}
                        score={v.score}
                      />
                    ))}
                </div>
              </div>

              {/* Opportunities (time savings) */}
              {result.opportunities?.length > 0 && (
                <div>
                  <SectionLabel icon={Wrench}>
                    Opportunities ({result.opportunities.length})
                  </SectionLabel>
                  <ul className="mt-2 space-y-1.5">
                    {result.opportunities.map((o) => (
                      <li
                        key={o.id}
                        className="flex items-start gap-2 rounded-md bg-slate-50 px-2.5 py-2 text-xs text-slate-600 dark:bg-slate-800/60 dark:text-slate-300"
                      >
                        <span className="mt-0.5 shrink-0 rounded bg-amber-100 px-1.5 text-[10px] font-semibold text-amber-700">
                          ~{Math.round(o.savingsMs / 100) / 10}s
                        </span>
                        <div>
                          <div className="font-medium text-slate-700 dark:text-slate-200">
                            {o.title}
                            {o.savingsBytes > 0 && (
                              <span className="ml-1.5 inline-flex items-center gap-0.5 text-[10px] text-slate-400">
                                <HardDrive size={9} />
                                {Math.round(o.savingsBytes / 1024)} KB
                              </span>
                            )}
                          </div>
                          <p className="mt-0.5 text-[11px] text-slate-400">
                            {stripLinks(o.description)}
                          </p>
                        </div>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {/* Diagnostics */}
              {result.diagnostics?.length > 0 && (
                <div>
                  <SectionLabel icon={AlertTriangle}>
                    Diagnostics ({result.diagnostics.length})
                  </SectionLabel>
                  <ul className="mt-2 space-y-1.5">
                    {result.diagnostics.map((d) => (
                      <li
                        key={d.id}
                        className="flex items-start gap-2 text-xs text-slate-600 dark:text-slate-300"
                      >
                        <span className="mt-0.5 h-1.5 w-1.5 shrink-0 rounded-full bg-amber-400" />
                        <div>
                          <span className="font-medium text-slate-700 dark:text-slate-200">
                            {d.title}
                          </span>
                          {d.displayValue && (
                            <span className="ml-1.5 text-[11px] text-amber-600">
                              {d.displayValue}
                            </span>
                          )}
                          <p className="mt-0.5 text-[11px] text-slate-400">
                            {stripLinks(d.description)}
                          </p>
                        </div>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {/* Passed audits */}
              {result.passedCount > 0 && (
                <div>
                  <SectionLabel icon={CheckCircle2}>
                    Passed audits ({result.passedCount})
                  </SectionLabel>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {result.passed.map((p) => (
                      <span
                        key={p.id}
                        className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] text-emerald-700 dark:bg-emerald-950/30"
                      >
                        {p.title}
                      </span>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          <a
            href={`https://pagespeed.web.dev/report?url=${encodeURIComponent(result.fetchedUrl)}`}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 hover:underline"
          >
            <ExternalLink size={12} /> Open the full Google report
          </a>
        </div>
      )}
    </div>
  );
}

function SectionLabel({ icon: Icon, children }) {
  return (
    <h4 className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wide text-slate-400">
      <Icon size={12} /> {children}
    </h4>
  );
}

function MetricChip({ label, value, score }) {
  const color =
    score == null
      ? 'text-slate-700 dark:text-slate-200'
      : score >= 90
        ? 'text-emerald-600'
        : score >= 50
          ? 'text-amber-600'
          : 'text-rose-600';
  return (
    <div className="rounded-lg border border-slate-200 bg-white px-3 py-2 dark:border-slate-700 dark:bg-slate-900">
      <div className="text-[10px] uppercase tracking-wide text-slate-400">{label}</div>
      <div className={`text-sm font-bold ${color}`}>{value}</div>
    </div>
  );
}

function VerdictPill({ verdict }) {
  const map = {
    good: { cls: 'bg-emerald-100 text-emerald-700', label: 'Good' },
    'needs-work': { cls: 'bg-amber-100 text-amber-700', label: 'Needs work' },
    poor: { cls: 'bg-rose-100 text-rose-700', label: 'Poor' },
  };
  const v = map[verdict] || map['needs-work'];
  return (
    <span className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold ${v.cls}`}>
      {v.label}
    </span>
  );
}

function ImpactPill({ impact }) {
  const map = {
    high: 'bg-rose-100 text-rose-700',
    medium: 'bg-amber-100 text-amber-700',
    low: 'bg-slate-100 text-slate-600 dark:bg-slate-800',
  };
  return (
    <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold capitalize ${map[impact] || map.medium}`}>
      {impact}
    </span>
  );
}

// Lighthouse descriptions contain markdown links — show plain text.
function stripLinks(s) {
  return String(s || '')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

function ScoreRing({ label, score }) {
  const val = score == null ? null : score;
  const color =
    val == null
      ? 'text-slate-400'
      : val >= 90
        ? 'text-emerald-600'
        : val >= 50
          ? 'text-amber-600'
          : 'text-rose-600';
  return (
    <div className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-center dark:border-slate-700 dark:bg-slate-900">
      <div className={`text-xl font-bold ${color}`}>{val == null ? '—' : val}</div>
      <div className="text-[10px] uppercase tracking-wide text-slate-400">{label}</div>
    </div>
  );
}

function labelize(k) {
  return k
    .replace(/([A-Z])/g, ' $1')
    .replace(/^./, (c) => c.toUpperCase())
    .trim();
}
