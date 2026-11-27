import { useEffect, useMemo, useState } from 'react';
import {
  Terminal,
  KeyRound,
  Copy,
  Check,
  AlertTriangle,
  Globe,
  ShieldAlert,
  Rocket,
  ChevronLeft,
  ChevronRight,
  Download,
  Search as SearchIcon,
  Layers,
  RefreshCw,
} from 'lucide-react';
import TopBar from '../components/TopBar.jsx';
import { useAuth } from '../hooks/useAuth.jsx';
import { api } from '../api/client.js';
import { useToast } from '../components/Toast.jsx';
import {
  AGENT_API_GROUPS,
  flattenAgentEndpoints,
  buildExampleCurl,
  buildAgentPostmanCollection,
} from '../lib/agentApiSpec.js';

/**
 * Developer documentation for the external "Agent API" — a per-company
 * API-key-authenticated surface meant for trusted server-to-server callers
 * (couriers, support tools, an AI/voice agent) rather than the staff JWT
 * login flow the rest of the portal uses.
 *
 * Structure: intro cards (overview/auth/scope), then a category → endpoint
 * list → endpoint detail drill-down (agentApiSpec.js is the single source
 * of truth both this UI and the downloadable Postman collection read
 * from), so adding a new endpoint only means editing one data file.
 */
export default function Developers() {
  const { company } = useAuth();
  const agentBase = `${api.defaults.baseURL || ''}/agent`;
  const companySlug = company?.slug || '<company-slug>';

  // nav.level: 'categories' | 'list' | 'detail'
  const [nav, setNav] = useState({ level: 'categories' });
  const endpoints = useMemo(() => flattenAgentEndpoints(), []);
  const totalEndpoints = endpoints.length;

  const openCategory = () => setNav({ level: 'list' });
  const openEndpoint = (id) => setNav({ level: 'detail', endpointId: id });
  const backToCategories = () => setNav({ level: 'categories' });
  const backToList = () => setNav({ level: 'list' });

  return (
    <>
      <TopBar
        title="Developers"
        subtitle="The Agent API — connect external tools, couriers, or an AI agent to your store's data."
      />

      <div className="mx-auto max-w-3xl space-y-5 pb-16">
        {nav.level === 'categories' && (
          <>
            <OverviewCard agentBase={agentBase} />
            <AuthCard companySlug={companySlug} />
            <ScopeCard agentBase={agentBase} />
            <CategoryGrid totalEndpoints={totalEndpoints} onOpen={openCategory} />
            <RoadmapCard />
          </>
        )}

        {nav.level === 'list' && (
          <EndpointListView
            endpoints={endpoints}
            onBack={backToCategories}
            onOpen={openEndpoint}
            agentBase={agentBase}
            companySlug={companySlug}
          />
        )}

        {nav.level === 'detail' && (
          <EndpointDetailView
            endpoint={endpoints.find((e) => e.id === nav.endpointId)}
            onBack={backToList}
            onPick={openEndpoint}
            endpoints={endpoints}
            agentBase={agentBase}
          />
        )}
      </div>
    </>
  );
}

/* ─────────────── shared primitives ─────────────── */

function Card({ icon: Icon, title, subtitle, children }) {
  return (
    <section className="glass rounded-2xl p-6 shadow-sm">
      <div className="mb-4 flex items-center gap-2.5">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-emerald-500 to-teal-600 text-white shadow-lg shadow-emerald-500/30">
          <Icon size={16} />
        </div>
        <div className="min-w-0">
          <h2 className="text-sm font-bold text-slate-900 dark:text-white">{title}</h2>
          {subtitle && <p className="text-[11px] text-slate-500">{subtitle}</p>}
        </div>
      </div>
      {children}
    </section>
  );
}

function CodeBlock({ code, lang = '' }) {
  const toast = useToast();
  const [copied, setCopied] = useState(false);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      toast.error('Could not copy — select the text manually');
    }
  };

  return (
    <div className="relative">
      <button
        type="button"
        onClick={copy}
        title="Copy"
        className="absolute right-2 top-2 flex h-7 w-7 items-center justify-center rounded-lg bg-white/10 text-slate-300 transition hover:bg-white/20 hover:text-white"
      >
        {copied ? <Check size={13} /> : <Copy size={13} />}
      </button>
      <pre
        data-lang={lang}
        className="overflow-x-auto rounded-xl bg-slate-900 p-4 pr-11 text-[12px] leading-relaxed text-slate-100"
      >
        <code>{code}</code>
      </pre>
    </div>
  );
}

function MethodBadge({ method }) {
  const colors = {
    GET: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 ring-emerald-500/30',
    POST: 'bg-sky-500/15 text-sky-700 dark:text-sky-300 ring-sky-500/30',
    PATCH: 'bg-amber-500/15 text-amber-700 dark:text-amber-300 ring-amber-500/30',
    DELETE: 'bg-rose-500/15 text-rose-700 dark:text-rose-300 ring-rose-500/30',
  };
  return (
    <span
      className={`inline-flex h-6 shrink-0 items-center rounded-md px-2 text-[11px] font-bold tracking-wide ring-1 ${colors[method] || colors.GET}`}
    >
      {method}
    </span>
  );
}

function ScopeBadge({ scope }) {
  if (!scope || scope === 'both') {
    return (
      <span className="inline-flex h-6 shrink-0 items-center rounded-md bg-slate-100 px-2 text-[11px] font-semibold text-slate-600 ring-1 ring-slate-300 dark:bg-slate-800 dark:text-slate-300 dark:ring-slate-700">
        admin + customer
      </span>
    );
  }
  return (
    <span
      className={`inline-flex h-6 shrink-0 items-center rounded-md px-2 text-[11px] font-semibold ring-1 ${
        scope === 'admin'
          ? 'bg-violet-500/15 text-violet-700 ring-violet-500/30 dark:text-violet-300'
          : 'bg-teal-500/15 text-teal-700 ring-teal-500/30 dark:text-teal-300'
      }`}
    >
      {scope} only
    </span>
  );
}

function Callout({ tone = 'amber', icon: Icon = AlertTriangle, children }) {
  const tones = {
    amber:
      'border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-300',
    rose:
      'border-rose-200 bg-rose-50 text-rose-800 dark:border-rose-900/50 dark:bg-rose-950/30 dark:text-rose-300',
    sky:
      'border-sky-200 bg-sky-50 text-sky-800 dark:border-sky-900/50 dark:bg-sky-950/30 dark:text-sky-300',
  };
  return (
    <div className={`flex items-start gap-2 rounded-xl border px-3.5 py-3 text-xs leading-relaxed ${tones[tone]}`}>
      <Icon size={14} className="mt-0.5 shrink-0" />
      <div>{children}</div>
    </div>
  );
}

function Table({ columns, rows }) {
  if (!rows.length) return null;
  return (
    <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800">
      <table className="w-full text-left text-xs">
        <thead>
          <tr className="border-b border-slate-200 bg-slate-50 dark:border-slate-800 dark:bg-slate-900/60">
            {columns.map((c) => (
              <th key={c} className="px-3 py-2 font-semibold text-slate-600 dark:text-slate-300">
                {c}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr
              key={i}
              className={i < rows.length - 1 ? 'border-b border-slate-100 dark:border-slate-800/70' : ''}
            >
              {r.map((cell, j) => (
                <td key={j} className="break-words px-3 py-2 align-top text-slate-600 dark:text-slate-300">
                  {cell}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Code({ children }) {
  return (
    <code className="rounded bg-slate-100 px-1 py-0.5 font-mono text-[11px] text-emerald-700 dark:bg-slate-800 dark:text-emerald-400">
      {children}
    </code>
  );
}

function SubHeading({ children }) {
  return (
    <div className="mb-2 mt-5 text-[10px] font-bold uppercase tracking-wider text-slate-400">
      {children}
    </div>
  );
}

function BackLink({ onClick, children }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="mb-1 flex items-center gap-1 text-xs font-semibold text-slate-500 transition hover:text-slate-800 dark:hover:text-slate-100"
    >
      <ChevronLeft size={14} />
      {children}
    </button>
  );
}

function downloadPostmanCollection(agentBase, companySlug) {
  const collection = buildAgentPostmanCollection({ agentBase, companySlug });
  const blob = new Blob([JSON.stringify(collection, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `brainybox-agent-api${companySlug && companySlug !== '<company-slug>' ? `-${companySlug}` : ''}.postman_collection.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

/* ─────────────── intro sections (categories level) ─────────────── */

function OverviewCard({ agentBase }) {
  return (
    <Card
      icon={Globe}
      title="Overview"
      subtitle="A small, external-facing API for trusted server-to-server callers"
    >
      <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-300">
        The Agent API lets a trusted partner — a delivery courier, a support tool, or an AI/voice
        agent — read and manage your store's data without a staff portal login. It's authenticated
        by a per-company API key instead of the email/password + session flow the rest of this
        portal uses, so it's meant to be called from a server or backend process, never from a
        browser or a mobile app a customer could inspect.
      </p>
      <p className="mt-3 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
        Every list endpoint filters and paginates <strong>server-side</strong> — pass{' '}
        <Code>page</Code>/<Code>perPage</Code> plus whatever filters that resource supports, and
        you get back only the rows you asked for. Use <Code>GET /search</Code> when you don't know
        which resource to look in first.
      </p>
      <div className="mt-4">
        <div className="mb-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">
          Base URL
        </div>
        <CodeBlock code={agentBase} />
      </div>
    </Card>
  );
}

function AuthCard({ companySlug }) {
  return (
    <Card icon={KeyRound} title="Authentication" subtitle="Every request needs one header">
      <div className="space-y-4">
        <CodeBlock code={`X-Agent-Api-Key: <your key>`} />
        <ul className="list-disc space-y-1.5 pl-4 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
          <li>
            The key is <strong>per-company</strong> — it identifies which tenant's data you can
            see. There's no separate company id to pass anywhere.
          </li>
          <li>A missing or invalid key returns a 401.</li>
          <li>
            Treat it like a password — it grants access to this company's data, so keep it on a
            server, never in a browser, mobile app, or anywhere a customer could extract it.
          </li>
        </ul>

        <div>
          <div className="mb-2 text-xs font-bold text-slate-800 dark:text-slate-100">
            Getting a key
          </div>
          <ApiKeyManager />
          <p className="mt-3 text-[11px] leading-relaxed text-slate-400">
            Prefer the terminal? The same thing is still available from the backend:{' '}
            <code className="rounded bg-slate-100 px-1 py-0.5 dark:bg-slate-800">
              npm run agent:key -- {companySlug} --rotate
            </code>
          </p>
        </div>
      </div>
    </Card>
  );
}

// Self-service key generation/rotation — calls the SAME backend action the
// `npm run agent:key` CLI script triggers, just from the portal instead of
// a terminal. Owner/manager/master only (enforced server-side too — this
// UI just reflects that, it isn't the actual gate). Generating and
// rotating are the same call: there's no separate "first key" mode since
// the plaintext is never recoverable either way, so an existing key just
// gets a confirmation prompt first (it invalidates immediately).
function ApiKeyManager() {
  const toast = useToast();
  const [status, setStatus] = useState('loading'); // 'loading' | 'ready' | 'error'
  const [configured, setConfigured] = useState(false);
  const [revealedKey, setRevealedKey] = useState(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    api
      .get('/company/me/agent-key')
      .then((res) => {
        if (cancelled) return;
        setConfigured(!!res.data?.configured);
        setStatus('ready');
      })
      .catch(() => {
        if (!cancelled) setStatus('error');
      });
    return () => {
      cancelled = true;
    };
  }, []);

  async function handleGenerate() {
    if (configured) {
      const ok = window.confirm(
        'This immediately invalidates the current Agent API key — anything already using it (a voice agent, a script) will start getting 401s until you update it with the new one. Continue?',
      );
      if (!ok) return;
    }
    setBusy(true);
    try {
      const res = await api.post('/company/me/agent-key');
      setRevealedKey(res.data.key);
      setConfigured(true);
      toast.success(configured ? 'Key rotated' : 'Key generated');
    } catch (err) {
      toast.error(err.response?.data?.error || 'Could not generate a key');
    } finally {
      setBusy(false);
    }
  }

  if (status === 'loading') {
    return <p className="text-xs text-slate-400">Checking key status…</p>;
  }

  if (status === 'error') {
    return <p className="text-xs text-rose-500">Couldn't check the key status. Try reloading the page.</p>;
  }

  if (revealedKey) {
    return (
      <div className="space-y-2.5">
        <Callout tone="amber">
          Copy this now — it's shown <strong>once</strong> and can't be recovered afterward. Only
          its hash is stored.
        </Callout>
        <CodeBlock code={revealedKey} />
        <button
          type="button"
          onClick={() => setRevealedKey(null)}
          className="text-xs font-semibold text-slate-500 underline-offset-2 hover:text-slate-800 hover:underline dark:hover:text-slate-100"
        >
          I've saved it — hide this
        </button>
      </div>
    );
  }

  return (
    <div className="flex flex-wrap items-center gap-3">
      <button
        type="button"
        onClick={handleGenerate}
        disabled={busy}
        className="flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-2 text-xs font-semibold text-white transition hover:bg-slate-700 disabled:opacity-50 dark:bg-white dark:text-slate-900 dark:hover:bg-slate-200"
      >
        {configured ? <RefreshCw size={13} /> : <KeyRound size={13} />}
        {busy ? 'Working…' : configured ? 'Rotate key' : 'Generate key'}
      </button>
      <span className="text-xs text-slate-500">
        {configured ? 'A key is configured for this company.' : 'No key configured yet.'}
      </span>
    </div>
  );
}

function ScopeCard({ agentBase }) {
  return (
    <Card
      icon={ShieldAlert}
      title="Scope — admin vs. customer"
      subtitle="The same key can act company-wide, or as ONE specific shopper"
    >
      <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-300">
        Two optional headers narrow what the key is allowed to do on a given request — the
        mechanism a voice/chat agent uses to say "I'm now acting on behalf of the person on the
        phone" without needing a separate login per customer.
      </p>

      <SubHeading>Headers</SubHeading>
      <Table
        columns={['Header', 'Values', 'Effect']}
        rows={[
          [
            <Code key="h1">X-Agent-Scope</Code>,
            <Code key="v1">admin</Code>,
            <>Default when omitted. Full company-wide access, writes everywhere.</>,
          ],
          [
            <Code key="h2">X-Agent-Scope</Code>,
            <Code key="v2">customer</Code>,
            <>
              Requires <Code>X-Agent-Customer-Phone</Code> below. Every request is hard-scoped to
              that ONE shopper — their own orders/cart/profile only.
            </>,
          ],
          [
            <Code key="h3">X-Agent-Customer-Phone</Code>,
            <>
              any phone format, e.g. <Code>01712345678</Code>
            </>,
            <>
              Only read in <Code>customer</Code> scope. Matched by the same last-10-digit rule the
              rest of the app uses. Unrecognised phone → 404.
            </>,
          ],
        ]}
      />

      <SubHeading>Example — acting as a specific caller</SubHeading>
      <CodeBlock
        lang="bash"
        code={`curl "${agentBase}/customers/me" \\\n  -H "X-Agent-Api-Key: <your key>" \\\n  -H "X-Agent-Scope: customer" \\\n  -H "X-Agent-Customer-Phone: 01712345678"`}
      />
    </Card>
  );
}

// The category level — right now a single "Agent APIs" category, kept as
// its own clickable card (rather than jumping straight to the list) so
// this page has somewhere to grow a second category later without a
// reshuffle.
function CategoryGrid({ totalEndpoints, onOpen }) {
  return (
    <Card icon={Layers} title="API reference" subtitle="Pick a category to browse its endpoints">
      <button
        type="button"
        onClick={onOpen}
        className="group flex w-full items-center justify-between rounded-xl border border-slate-200 p-4 text-left transition hover:border-emerald-400 hover:bg-emerald-50/50 dark:border-slate-800 dark:hover:border-emerald-700 dark:hover:bg-emerald-950/20"
      >
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-emerald-500 to-teal-600 text-white">
            <Terminal size={16} />
          </div>
          <div>
            <div className="text-sm font-bold text-slate-900 dark:text-white">Agent APIs</div>
            <div className="text-[11px] text-slate-500">
              {totalEndpoints} endpoints across {AGENT_API_GROUPS.length} resources — products,
              orders, customers, coupons, carts, dashboard & finance
            </div>
          </div>
        </div>
        <ChevronRight
          size={18}
          className="shrink-0 text-slate-400 transition group-hover:translate-x-0.5 group-hover:text-emerald-600"
        />
      </button>
    </Card>
  );
}

function RoadmapCard() {
  return (
    <Card icon={Rocket} title="What's next" subtitle="Everything in the categories above is live — this is what's still out of scope">
      <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-300">
        Products, orders, customers (with children), coupons, carts, and dashboard/finance are all
        live today, each with the admin/customer scope split described above. Not yet covered:
        automations, vendors, purchase orders, expenses, and staff-user management — those stay
        portal-only for now.
      </p>
      <div className="mt-3">
        <Callout tone="sky" icon={Rocket}>
          Have a use case that needs one of those, or a filter/field the endpoints above are
          missing? That's exactly the kind of thing this page should grow to cover next.
        </Callout>
      </div>
    </Card>
  );
}

/* ─────────────── list level ─────────────── */

function EndpointListView({ endpoints, onBack, onOpen, agentBase, companySlug }) {
  const [q, setQ] = useState('');
  const toast = useToast();

  const grouped = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const byGroup = new Map();
    for (const ep of endpoints) {
      const hay = `${ep.method} ${ep.path} ${ep.summary}`.toLowerCase();
      if (needle && !hay.includes(needle)) continue;
      if (!byGroup.has(ep.groupKey)) byGroup.set(ep.groupKey, { title: ep.groupTitle, items: [] });
      byGroup.get(ep.groupKey).items.push(ep);
    }
    return Array.from(byGroup.values());
  }, [endpoints, q]);

  return (
    <>
      <BackLink onClick={onBack}>Categories</BackLink>
      <Card icon={Terminal} title="Agent APIs" subtitle={`${endpoints.length} endpoints — click one for full detail`}>
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <div className="relative flex-1">
            <SearchIcon size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Filter by path or description…"
              className="w-full rounded-lg border border-slate-200 bg-white py-2 pl-8 pr-3 text-xs outline-none ring-emerald-500/40 focus:ring-2 dark:border-slate-700 dark:bg-slate-900"
            />
          </div>
          <button
            type="button"
            onClick={() => {
              downloadPostmanCollection(agentBase, companySlug);
              toast.success('Postman collection downloaded');
            }}
            className="flex shrink-0 items-center justify-center gap-1.5 rounded-lg bg-slate-900 px-3 py-2 text-xs font-semibold text-white transition hover:bg-slate-700 dark:bg-white dark:text-slate-900 dark:hover:bg-slate-200"
          >
            <Download size={13} />
            Download Postman collection
          </button>
        </div>

        <div className="mt-4 divide-y divide-slate-100 dark:divide-slate-800/70">
          {grouped.map((g) => (
            <div key={g.title} className="py-3 first:pt-0">
              <div className="mb-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                {g.title}
              </div>
              <div className="space-y-1">
                {g.items.map((ep) => (
                  <button
                    key={ep.id}
                    type="button"
                    onClick={() => onOpen(ep.id)}
                    className="group flex w-full items-center gap-3 rounded-lg px-2 py-2 text-left transition hover:bg-slate-50 dark:hover:bg-slate-800/60"
                  >
                    <MethodBadge method={ep.method} />
                    <code className="w-[210px] shrink-0 truncate font-mono text-xs font-semibold text-slate-800 dark:text-slate-100">
                      {ep.path}
                    </code>
                    <span className="min-w-0 flex-1 truncate text-xs text-slate-500">{ep.summary}</span>
                    <ChevronRight size={14} className="shrink-0 text-slate-300 transition group-hover:text-emerald-600" />
                  </button>
                ))}
              </div>
            </div>
          ))}
          {grouped.length === 0 && (
            <p className="py-6 text-center text-xs text-slate-400">No endpoints match "{q}".</p>
          )}
        </div>
      </Card>
    </>
  );
}

/* ─────────────── detail level ─────────────── */

function EndpointDetailView({ endpoint, onBack, onPick, endpoints, agentBase }) {
  if (!endpoint) {
    return (
      <>
        <BackLink onClick={onBack}>Agent APIs</BackLink>
        <Card icon={Terminal} title="Not found">
          <p className="text-xs text-slate-500">That endpoint doesn't exist anymore.</p>
        </Card>
      </>
    );
  }

  const idx = endpoints.findIndex((e) => e.id === endpoint.id);
  const prev = endpoints[idx - 1];
  const next = endpoints[idx + 1];
  const curl = buildExampleCurl(agentBase, endpoint);

  return (
    <>
      <BackLink onClick={onBack}>Agent APIs / {endpoint.groupTitle}</BackLink>
      <Card icon={Terminal} title={endpoint.summary} subtitle={endpoint.groupTitle}>
        <div className="flex flex-wrap items-center gap-2">
          <MethodBadge method={endpoint.method} />
          <code className="font-mono text-sm font-semibold text-slate-800 dark:text-slate-100">
            {endpoint.path}
          </code>
          <ScopeBadge scope={endpoint.scope} />
        </div>

        {endpoint.description && (
          <p className="mt-3 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
            {endpoint.description}
          </p>
        )}

        {endpoint.pathParams?.length > 0 && (
          <>
            <SubHeading>Path parameters</SubHeading>
            <Table
              columns={['Param', 'Description']}
              rows={endpoint.pathParams.map((p) => [<Code key={p.name}>{p.name}</Code>, p.desc])}
            />
          </>
        )}

        {endpoint.query?.length > 0 && (
          <>
            <SubHeading>Query parameters</SubHeading>
            <Table
              columns={['Param', 'Required', 'Description']}
              rows={endpoint.query.map((p) => [
                <Code key={p.name}>{p.name}</Code>,
                p.required ? 'Yes' : 'No',
                p.desc,
              ])}
            />
          </>
        )}

        {endpoint.body && (
          <>
            <SubHeading>Request body</SubHeading>
            {endpoint.body.desc && (
              <p className="mb-2 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                {endpoint.body.desc}
              </p>
            )}
            <CodeBlock code={JSON.stringify(endpoint.body.example, null, 2)} lang="json" />
          </>
        )}

        <SubHeading>Example request</SubHeading>
        <CodeBlock code={curl} lang="bash" />

        {endpoint.exampleResponse && (
          <>
            <SubHeading>
              Example response — <span className="text-emerald-600 dark:text-emerald-400">200 OK</span>
            </SubHeading>
            <CodeBlock code={endpoint.exampleResponse} lang="json" />
          </>
        )}

        {endpoint.errors?.length > 0 && (
          <>
            <SubHeading>Errors</SubHeading>
            <Table
              columns={['Status', 'Body', 'Meaning']}
              rows={endpoint.errors.map((e, i) => [
                e[0],
                <Code key={i}>{e[1]}</Code>,
                e[2],
              ])}
            />
          </>
        )}

        <div className="mt-6 flex items-center justify-between border-t border-slate-100 pt-4 dark:border-slate-800">
          <button
            type="button"
            disabled={!prev}
            onClick={() => prev && onPick(prev.id)}
            className="flex items-center gap-1 text-xs font-semibold text-slate-500 transition hover:text-slate-800 disabled:opacity-30 dark:hover:text-slate-100"
          >
            <ChevronLeft size={14} />
            {prev ? `${prev.method} ${prev.path}` : 'Start'}
          </button>
          <button
            type="button"
            disabled={!next}
            onClick={() => next && onPick(next.id)}
            className="flex items-center gap-1 text-xs font-semibold text-slate-500 transition hover:text-slate-800 disabled:opacity-30 dark:hover:text-slate-100"
          >
            {next ? `${next.method} ${next.path}` : 'End'}
            <ChevronRight size={14} />
          </button>
        </div>
      </Card>
    </>
  );
}
