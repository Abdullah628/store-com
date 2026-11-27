import { useEffect, useState } from 'react';
import {
  Sparkles,
  TrendingUp,
  Search,
  BarChart3,
  Share2,
  ArrowRight,
} from 'lucide-react';
import TopBar from '../components/TopBar.jsx';
import Spinner from '../components/Spinner.jsx';
import { useToast } from '../components/Toast.jsx';
import { fetchAnalysisContext, runAiAnalysis } from '../api/client.js';

// Each card runs one AI analysis ON DEMAND (button click) because AI
// costs money — nothing runs automatically when the page loads.
const SECTIONS = [
  {
    kind: 'sales',
    title: 'Sales & products',
    desc: 'Monthly trends + which products to promote, restock, bundle, or add.',
    icon: TrendingUp,
  },
  {
    kind: 'seo',
    title: 'SEO health',
    desc: 'What to fix first across your pages for the biggest organic gains.',
    icon: BarChart3,
  },
  {
    kind: 'ranking',
    title: 'Google ranking',
    desc: 'Keywords worth targeting + on-page / content / authority moves.',
    icon: Search,
  },
  {
    kind: 'social',
    title: 'Social & leads',
    desc: 'Grow organic leads from Facebook, Instagram, Google + AI search.',
    icon: Share2,
  },
];

export default function AiAnalysis() {
  const toast = useToast();
  const [context, setContext] = useState(null);

  useEffect(() => {
    fetchAnalysisContext()
      .then(setContext)
      .catch(() => setContext({ aiProvider: null }));
  }, []);

  const aiReady = !!context?.aiProvider;

  return (
    <div className="flex h-[calc(100vh-4rem)] flex-col">
      <TopBar
        title={
          <span className="flex items-center gap-2">
            <Sparkles size={16} className="text-emerald-600" /> AI Analysis
          </span>
        }
        subtitle="On-demand AI insights for your store"
      />
      <div className="flex-1 overflow-y-auto p-4">
        <div className="mx-auto max-w-4xl space-y-4">
          {!aiReady && (
            <div className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-800 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-200">
              No AI key configured. Add an Anthropic or Groq key in{' '}
              <a href="/settings" className="font-semibold underline">
                Settings → AI
              </a>{' '}
              to enable analysis.
            </div>
          )}

          <p className="text-xs text-slate-500">
            Each report runs only when you click <strong>Generate</strong> — AI
            usage is billed to your own API key, so nothing runs automatically.
          </p>

          {SECTIONS.map((s) => (
            <AnalysisCard
              key={s.kind}
              section={s}
              aiReady={aiReady}
              context={context}
              onError={(m) => toast.error(m)}
            />
          ))}
        </div>
      </div>
    </div>
  );
}

function AnalysisCard({ section, aiReady, context, onError }) {
  const { kind, title, desc, icon: Icon } = section;
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState(null);
  const [provider, setProvider] = useState('');

  async function generate() {
    setLoading(true);
    try {
      const data = await runAiAnalysis(kind);
      setResult(data.result);
      setProvider(data.provider);
    } catch (err) {
      onError(err.response?.data?.error || 'Analysis failed.');
    } finally {
      setLoading(false);
    }
  }

  // Channel hints for the social card.
  const socialHint =
    kind === 'social' && context
      ? `Facebook ${context.facebookConnected ? '✓' : '✗'} · Instagram ${
          context.instagramConnected ? '✓' : '✗'
        }`
      : '';

  return (
    <div className="rounded-2xl border border-slate-200 bg-white/60 p-5 dark:border-slate-700 dark:bg-slate-900/40">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600 dark:bg-emerald-950/40">
            <Icon size={18} />
          </span>
          <div>
            <h3 className="text-sm font-bold text-slate-800 dark:text-slate-100">
              {title}
            </h3>
            <p className="mt-0.5 max-w-md text-xs text-slate-500">{desc}</p>
            {socialHint && (
              <p className="mt-1 text-[11px] text-slate-400">{socialHint}</p>
            )}
          </div>
        </div>
        <button
          type="button"
          onClick={generate}
          disabled={!aiReady || loading}
          className="inline-flex items-center gap-1.5 rounded-lg bg-gradient-to-br from-emerald-500 to-teal-600 px-3.5 py-2 text-xs font-semibold text-white shadow disabled:opacity-50"
        >
          {loading ? <Spinner size={13} /> : <Sparkles size={13} />}
          {result ? 'Regenerate' : 'Generate'}
        </button>
      </div>

      {result && (
        <div className="mt-4 space-y-4 border-t border-slate-100 pt-4 dark:border-slate-800">
          {result.summary && (
            <p className="text-sm leading-relaxed text-slate-700 dark:text-slate-200">
              {result.summary}
            </p>
          )}

          {result.highlights?.length > 0 && (
            <div>
              <h4 className="text-[11px] font-bold uppercase tracking-wide text-slate-400">
                Highlights
              </h4>
              <ul className="mt-1.5 space-y-1">
                {result.highlights.map((h, i) => (
                  <li
                    key={i}
                    className="flex items-start gap-2 text-xs text-slate-600 dark:text-slate-300"
                  >
                    <span className="mt-1 h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-500" />
                    {h}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {result.actions?.length > 0 && (
            <div>
              <h4 className="text-[11px] font-bold uppercase tracking-wide text-slate-400">
                Recommended actions
              </h4>
              <ul className="mt-2 space-y-2">
                {result.actions.map((a, i) => (
                  <li
                    key={i}
                    className="rounded-lg border border-slate-200 bg-white px-3 py-2 dark:border-slate-700 dark:bg-slate-900"
                  >
                    <div className="flex items-center gap-2">
                      <PriorityPill priority={a.priority} />
                      <span className="text-xs font-semibold text-slate-800 dark:text-slate-100">
                        {a.title}
                      </span>
                    </div>
                    {a.detail && (
                      <p className="mt-1 flex items-start gap-1.5 text-[11px] leading-relaxed text-slate-500">
                        <ArrowRight size={12} className="mt-0.5 shrink-0" />
                        {a.detail}
                      </p>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {provider && (
            <p className="text-[10px] text-slate-400">
              Generated by {provider}. Review before acting — AI can be wrong.
            </p>
          )}
        </div>
      )}
    </div>
  );
}

function PriorityPill({ priority }) {
  const map = {
    high: 'bg-rose-100 text-rose-700',
    medium: 'bg-amber-100 text-amber-700',
    low: 'bg-slate-100 text-slate-600 dark:bg-slate-800',
  };
  return (
    <span
      className={`rounded-full px-2 py-0.5 text-[10px] font-semibold capitalize ${
        map[priority] || map.medium
      }`}
    >
      {priority}
    </span>
  );
}
