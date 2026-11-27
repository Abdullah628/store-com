import { useEffect, useRef, useState } from 'react';
import {
  X,
  BookOpen,
  Sparkles,
  ChevronDown,
  Wand2,
  Send,
  CheckCircle2,
  Bot,
  User,
  ExternalLink,
} from 'lucide-react';
import clsx from 'clsx';
import {
  extractTrackingKeys,
  askTrackingAssistant,
} from '../api/client.js';
import { useToast } from './Toast.jsx';
import { useAuth } from '../hooks/useAuth.jsx';
import Spinner from './Spinner.jsx';
import { SETUP_GUIDES, AI_HELP_SUGGESTIONS } from './trackingSetupContent.js';

const FIELD_LABELS = {
  googleTagManagerId: 'GTM container ID',
  ga4MeasurementId: 'GA4 Measurement ID',
  ga4ApiSecret: 'GA4 API secret',
  metaPixelId: 'Meta Pixel ID',
  metaCapiAccessToken: 'Meta Conversions API token',
  tiktokPixelId: 'TikTok Pixel ID',
  tiktokEventsApiAccessToken: 'TikTok Events API token',
};

/**
 * Setup guide + AI assistant modal for the Tracking & Analytics tab.
 *
 *   · "Setup Guide" tab — static numbered steps per platform (GTM, GA4,
 *     Meta, TikTok) so a non-technical merchant can find every ID/secret
 *     on their own.
 *   · "Ask AI" tab — free-form chat for anything setup-related, PLUS a
 *     paste box: drop in the platform's own script/snippet (like the
 *     GTM bootstrap code) and it extracts the ID(s) automatically
 *     (regex first, AI fallback) and offers to fill the matching
 *     field(s) on the form behind this modal.
 *
 * `onApplyFields(partialFieldMap)` is called when the merchant accepts
 * extracted values — the caller (TrackingSettings.jsx) merges them into
 * its own state without overwriting anything already filled in.
 */
export default function TrackingSetupGuide({ onApplyFields, onClose }) {
  const [tab, setTab] = useState('guide');

  return (
    <div className="fixed inset-0 z-[110] flex items-start justify-center overflow-y-auto px-4 py-8">
      <div className="fixed inset-0 bg-slate-950/60 backdrop-blur-sm" onClick={onClose} />
      <div className="relative flex max-h-[85vh] w-full max-w-2xl flex-col rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-950">
        <div className="flex items-center justify-between border-b border-slate-200/70 px-5 py-4 dark:border-slate-800/70">
          <div className="flex items-center gap-2 text-base font-bold text-slate-900 dark:text-white">
            <Wand2 size={16} className="text-emerald-500" />
            Tracking &amp; Analytics setup
          </div>
          <button
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X size={16} />
          </button>
        </div>

        <div className="flex gap-1 border-b border-slate-200 px-5 dark:border-slate-800">
          <TabButton active={tab === 'guide'} onClick={() => setTab('guide')} icon={BookOpen}>
            Setup guide
          </TabButton>
          <TabButton active={tab === 'ai'} onClick={() => setTab('ai')} icon={Sparkles}>
            Ask AI
          </TabButton>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto">
          {tab === 'guide' ? (
            <SetupGuidePanel />
          ) : (
            <AiAssistantPanel onApplyFields={onApplyFields} />
          )}
        </div>
      </div>
    </div>
  );
}

function TabButton({ active, onClick, icon: Icon, children }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={clsx(
        'relative flex items-center gap-1.5 px-3 py-2.5 text-sm font-medium transition',
        active
          ? 'text-slate-900 dark:text-slate-100'
          : 'text-slate-500 hover:text-slate-700',
      )}
    >
      <Icon size={14} />
      {children}
      {active && <span className="absolute inset-x-0 -bottom-px h-0.5 bg-emerald-500" />}
    </button>
  );
}

// ─── Setup guide tab ────────────────────────────────────────────────

function SetupGuidePanel() {
  const [openKey, setOpenKey] = useState(SETUP_GUIDES[0].key);
  return (
    <div className="space-y-2 p-5">
      <p className="text-xs text-slate-500">
        Follow whichever platforms you actually use — none of these are
        required together. Once you have an ID/secret, paste it into the
        matching field on the Tracking &amp; Analytics tab (or use the
        "Ask AI" tab to paste a whole script and auto-fill it).
      </p>
      {SETUP_GUIDES.map((guide) => {
        const open = openKey === guide.key;
        return (
          <div
            key={guide.key}
            className="overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800"
          >
            <button
              type="button"
              onClick={() => setOpenKey(open ? null : guide.key)}
              className="flex w-full items-center justify-between px-4 py-3 text-left"
            >
              <div>
                <div className="text-sm font-semibold text-slate-900 dark:text-white">
                  {guide.title}
                </div>
                <div className="mt-0.5 flex flex-wrap gap-1">
                  {guide.fields.map((f) => (
                    <span
                      key={f}
                      className="rounded-full bg-slate-100 px-2 py-0.5 font-mono text-[10px] text-slate-500 dark:bg-slate-800 dark:text-slate-400"
                    >
                      {FIELD_LABELS[f] || f}
                    </span>
                  ))}
                </div>
              </div>
              <ChevronDown
                size={16}
                className={clsx('shrink-0 text-slate-400 transition', open && 'rotate-180')}
              />
            </button>
            {open && (
              <ol className="space-y-2 border-t border-slate-100 px-4 py-3 dark:border-slate-800/70">
                {guide.steps.map((step, i) => (
                  <li key={i} className="flex gap-2.5 text-xs text-slate-600 dark:text-slate-300">
                    <span className="flex h-4.5 w-4.5 shrink-0 items-center justify-center rounded-full bg-emerald-500/10 text-[10px] font-bold text-emerald-600 dark:text-emerald-400">
                      {i + 1}
                    </span>
                    <span className="leading-relaxed">{step}</span>
                  </li>
                ))}
              </ol>
            )}
          </div>
        );
      })}
    </div>
  );
}

// ─── Ask AI tab ─────────────────────────────────────────────────────

function AiAssistantPanel({ onApplyFields }) {
  const toast = useToast();
  const { company } = useAuth();
  const hasAiKey = !!(company?.anthropicApiKeySet || company?.groqApiKeySet);

  // Chat state
  const [messages, setMessages] = useState([]);
  const [question, setQuestion] = useState('');
  const [asking, setAsking] = useState(false);
  const scrollRef = useRef(null);

  // Paste-to-extract state
  const [pasteText, setPasteText] = useState('');
  const [extracting, setExtracting] = useState(false);
  const [extracted, setExtracted] = useState(null); // { found, method }
  const [appliedKeys, setAppliedKeys] = useState(() => new Set());

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: 'smooth' });
  }, [messages]);

  async function sendQuestion(q) {
    const text = (q ?? question).trim();
    if (!text || asking) return;
    setQuestion('');
    setMessages((m) => [...m, { role: 'user', content: text }]);
    setAsking(true);
    try {
      const history = messages.map((m) => ({ role: m.role, content: m.content }));
      const { answer } = await askTrackingAssistant(text, history);
      setMessages((m) => [...m, { role: 'assistant', content: answer }]);
    } catch (err) {
      toast.error(err.response?.data?.error || 'Could not reach the AI assistant.');
      setMessages((m) => m.slice(0, -1)); // drop the unanswered question
    } finally {
      setAsking(false);
    }
  }

  async function runExtract() {
    if (!pasteText.trim()) return;
    setExtracting(true);
    setExtracted(null);
    try {
      const { found, method } = await extractTrackingKeys(pasteText);
      setExtracted({ found, method });
      setAppliedKeys(new Set());
      if (Object.keys(found).length === 0) {
        toast.error("Couldn't find any tracking IDs in that text.");
      }
    } catch (err) {
      toast.error(err.response?.data?.error || 'Extraction failed.');
    } finally {
      setExtracting(false);
    }
  }

  function applyOne(key, value) {
    onApplyFields({ [key]: value });
    setAppliedKeys((prev) => new Set(prev).add(key));
    toast.success(`${FIELD_LABELS[key] || key} filled in`);
  }

  function applyAll() {
    if (!extracted?.found) return;
    onApplyFields(extracted.found);
    setAppliedKeys(new Set(Object.keys(extracted.found)));
    toast.success('All found fields filled in');
  }

  return (
    <div className="flex flex-col gap-4 p-5">
      {/* Paste-to-extract */}
      <div className="rounded-xl border border-slate-200 p-3 dark:border-slate-800">
        <div className="mb-2 text-xs font-semibold text-slate-700 dark:text-slate-300">
          Paste a script or snippet — I'll pull out the IDs
        </div>
        <textarea
          value={pasteText}
          onChange={(e) => setPasteText(e.target.value)}
          rows={4}
          placeholder={`<!-- Google Tag Manager -->\n<script>...GTM-XXXXXXX...</script>`}
          className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 font-mono text-[11px] text-slate-800 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
        />
        <div className="mt-2 flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={runExtract}
            disabled={!pasteText.trim() || extracting}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-emerald-500 px-3 text-xs font-semibold text-white hover:bg-emerald-600 disabled:opacity-50"
          >
            {extracting ? <Spinner size={12} /> : <Wand2 size={12} />}
            {extracting ? 'Reading…' : 'Extract keys'}
          </button>
          {extracted?.method === 'ai' && (
            <span className="text-[10px] text-slate-400">Used AI to read this</span>
          )}
        </div>

        {extracted && Object.keys(extracted.found).length > 0 && (
          <div className="mt-3 space-y-1.5 border-t border-slate-100 pt-3 dark:border-slate-800/70">
            {Object.entries(extracted.found).map(([key, value]) => (
              <div
                key={key}
                className="flex items-center justify-between gap-2 rounded-lg bg-slate-50 px-2.5 py-1.5 dark:bg-slate-900"
              >
                <div className="min-w-0">
                  <div className="text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                    {FIELD_LABELS[key] || key}
                  </div>
                  <div className="truncate font-mono text-[11px] text-slate-500">{value}</div>
                </div>
                {appliedKeys.has(key) ? (
                  <span className="flex shrink-0 items-center gap-1 text-[11px] font-semibold text-emerald-600 dark:text-emerald-400">
                    <CheckCircle2 size={12} /> Filled
                  </span>
                ) : (
                  <button
                    type="button"
                    onClick={() => applyOne(key, value)}
                    className="shrink-0 rounded-lg border border-slate-200 px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-white dark:border-slate-700 dark:text-slate-200"
                  >
                    Use this
                  </button>
                )}
              </div>
            ))}
            {Object.keys(extracted.found).length > 1 && (
              <button
                type="button"
                onClick={applyAll}
                className="mt-1 w-full rounded-lg bg-emerald-500/10 px-2.5 py-1.5 text-[11px] font-semibold text-emerald-700 hover:bg-emerald-500/20 dark:text-emerald-300"
              >
                Fill in all {Object.keys(extracted.found).length} fields
              </button>
            )}
          </div>
        )}
      </div>

      {/* Chat */}
      <div className="flex min-h-[220px] flex-1 flex-col rounded-xl border border-slate-200 dark:border-slate-800">
        <div ref={scrollRef} className="max-h-72 flex-1 space-y-3 overflow-y-auto p-3">
          {messages.length === 0 ? (
            <div className="space-y-2">
              <p className="text-xs text-slate-500">
                Ask anything about setting up GTM, GA4, Meta, or TikTok tracking.
              </p>
              <div className="flex flex-wrap gap-1.5">
                {AI_HELP_SUGGESTIONS.map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => sendQuestion(s)}
                    className="rounded-full border border-slate-200 px-2.5 py-1 text-[11px] text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-900"
                  >
                    {s}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            messages.map((m, i) => <ChatBubble key={i} role={m.role} content={m.content} />)
          )}
          {asking && (
            <div className="flex items-center gap-2 text-xs text-slate-400">
              <Bot size={13} /> <Spinner size={12} /> thinking…
            </div>
          )}
        </div>

        {!hasAiKey ? (
          <div className="border-t border-slate-200 px-3 py-2.5 text-[11px] text-slate-500 dark:border-slate-800">
            Add an Anthropic or Groq API key in{' '}
            <a href="/settings" className="inline-flex items-center gap-0.5 text-emerald-600 hover:underline dark:text-emerald-400">
              Settings → AI <ExternalLink size={9} />
            </a>{' '}
            to use the chat assistant. Paste-to-extract above still works
            without one for common snippets.
          </div>
        ) : (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              sendQuestion();
            }}
            className="flex items-center gap-2 border-t border-slate-200 p-2.5 dark:border-slate-800"
          >
            <input
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              placeholder="Ask anything…"
              disabled={asking}
              className="h-9 flex-1 rounded-lg border border-slate-200 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            />
            <button
              type="submit"
              disabled={!question.trim() || asking}
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-emerald-500 text-white hover:bg-emerald-600 disabled:opacity-50"
            >
              <Send size={14} />
            </button>
          </form>
        )}
      </div>
    </div>
  );
}

function ChatBubble({ role, content }) {
  const isUser = role === 'user';
  return (
    <div className={clsx('flex items-start gap-2', isUser && 'flex-row-reverse')}>
      <div
        className={clsx(
          'flex h-6 w-6 shrink-0 items-center justify-center rounded-full',
          isUser
            ? 'bg-slate-200 text-slate-600 dark:bg-slate-700 dark:text-slate-300'
            : 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400',
        )}
      >
        {isUser ? <User size={12} /> : <Bot size={12} />}
      </div>
      <div
        className={clsx(
          'max-w-[80%] whitespace-pre-wrap rounded-2xl px-3 py-2 text-xs leading-relaxed',
          isUser
            ? 'bg-emerald-500 text-white'
            : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200',
        )}
      >
        {content}
      </div>
    </div>
  );
}
