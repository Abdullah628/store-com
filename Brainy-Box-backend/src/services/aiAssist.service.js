import crypto from 'crypto';
import axios from 'axios';
import { logger } from '../utils/logger.js';

// Thin wrapper over the merchant's chosen AI provider. Anthropic is
// preferred; Groq (free, OpenAI-compatible) is the fallback. The
// company supplies its own key (stored encrypted), so AI cost is on
// the merchant — never on us. Every call is explicit + on-demand
// (button-triggered) because tokens cost money.

// Default models. Override globally via env, or per-company via the
// `aiModel` field (Settings → AI). Providers retire models over time, so
// a model that turns out to be unavailable for a key is swapped for one
// the key can use — see resolveUnavailableModel().
const ANTHROPIC_MODEL = process.env.ANTHROPIC_MODEL || 'claude-sonnet-4-6';
// Groq's recommended replacement for llama-3.3-70b-versatile (retired Aug 2026).
const GROQ_MODEL = process.env.GROQ_MODEL || 'openai/gpt-oss-120b';
const GROQ_PREFERRED = [GROQ_MODEL, 'openai/gpt-oss-120b', 'llama-3.3-70b-versatile', 'openai/gpt-oss-20b'];
// Groq ids that aren't general chat models.
const GROQ_NON_CHAT = /whisper|tts|guard|safeguard|playai|orpheus|compound|distil/i;

const PROVIDER_LABEL = { anthropic: 'Claude (Anthropic)', groq: 'Groq' };

export class AiNotConfiguredError extends Error {
  constructor() {
    super(
      'No AI key configured. Add an Anthropic or Groq API key in Settings → AI.',
    );
    this.status = 400;
    this.code = 'AI_NOT_CONFIGURED';
  }
}

// Every configured provider failed. Keeps each provider's error so the
// message covers all of them, not just whichever was tried last.
export class AiRequestError extends Error {
  constructor(attempts) {
    super(attempts.map((a) => `${a.provider}: ${a.err?.message || 'failed'}`).join('; '));
    this.attempts = attempts;
    // An upstream failure, not the portal user's fault.
    this.status = 502;
  }
}

// Ordered list of usable providers for a company. Anthropic is the
// preferred primary; Groq is the fallback. Both are returned when both
// keys are set, so a failing Anthropic call can transparently retry on
// Groq.
function providerCandidates(company) {
  const creds =
    typeof company.decryptCreds === 'function' ? company.decryptCreds() : company;
  const out = [];
  const anthropic = (creds.anthropicApiKey || '').trim();
  const groq = (creds.groqApiKey || '').trim();
  if (anthropic) out.push({ provider: 'anthropic', key: anthropic });
  if (groq) out.push({ provider: 'groq', key: groq });
  return out;
}

// The model name only applies to the provider it was written for —
// e.g. a "claude-…" override must NOT be sent to Groq on fallback.
function modelFor(provider, override) {
  const o = (override || '').trim();
  if (provider === 'anthropic') {
    return o.startsWith('claude') ? o : ANTHROPIC_MODEL;
  }
  return o && !o.startsWith('claude') ? o : GROQ_MODEL;
}

export function aiProviderFor(company) {
  return providerCandidates(company)[0]?.provider || null;
}

// ─── Unavailable-model recovery ─────────────────────────────────────────
// Caches are keyed by provider + a hash of the API key (never the key).
const MODEL_CACHE_TTL_MS = 6 * 60 * 60 * 1000;
const modelListCache = new Map(); // `${provider}:${keyHash}` → { at, models }
const replacementCache = new Map(); // `${provider}:${keyHash}:${model}` → { at, model }

const keyHash = (key) => crypto.createHash('sha256').update(key).digest('hex').slice(0, 16);
const fresh = (entry) => entry && Date.now() - entry.at < MODEL_CACHE_TTL_MS;

// Anthropic: 404 not_found_error ("model: <id>"). Groq/OpenAI: 404
// model_not_found, or model_decommissioned for a retired model.
function isModelUnavailable(err) {
  const status = err.response?.status;
  const e = err.response?.data?.error || {};
  if (e.code === 'model_not_found' || e.code === 'model_decommissioned') return true;
  if (/decommissioned|does not exist or you do not have access/i.test(e.message || '')) return true;
  return status === 404 && (e.type === 'not_found_error' || /^model:/i.test(e.message || ''));
}

async function listModels(provider, key) {
  const cacheKey = `${provider}:${keyHash(key)}`;
  const hit = modelListCache.get(cacheKey);
  if (fresh(hit)) return hit.models;
  let models;
  if (provider === 'anthropic') {
    const { data } = await axios.get('https://api.anthropic.com/v1/models', {
      params: { limit: 1000 },
      headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01' },
      timeout: 15_000,
    });
    models = (data?.data || []).map((m) => ({ id: m.id, created: Date.parse(m.created_at) || 0 }));
  } else {
    const { data } = await axios.get('https://api.groq.com/openai/v1/models', {
      headers: { authorization: `Bearer ${key}` },
      timeout: 15_000,
    });
    models = (data?.data || [])
      .filter((m) => m.active !== false)
      .map((m) => ({ id: m.id, created: (Number(m.created) || 0) * 1000 }));
  }
  modelListCache.set(cacheKey, { at: Date.now(), models });
  return models;
}

// A model this key can use instead of `unavailable`: the provider default
// when available, else the newest Sonnet → Haiku → anything (Claude), or a
// preferred / newest chat model (Groq).
function pickAvailableModel(provider, models, unavailable) {
  const usable = models
    .filter((m) => m.id !== unavailable)
    .sort((a, b) => b.created - a.created);
  const ids = new Set(usable.map((m) => m.id));
  if (provider === 'anthropic') {
    if (ids.has(ANTHROPIC_MODEL)) return ANTHROPIC_MODEL;
    const claude = usable.filter((m) => m.id.startsWith('claude'));
    return (
      claude.find((m) => /sonnet/i.test(m.id)) ||
      claude.find((m) => /haiku/i.test(m.id)) ||
      claude[0]
    )?.id || null;
  }
  return (
    GROQ_PREFERRED.find((id) => ids.has(id)) ||
    usable.find((m) => !GROQ_NON_CHAT.test(m.id))?.id ||
    null
  );
}

async function resolveUnavailableModel(provider, key, model) {
  const models = await listModels(provider, key).catch(() => null);
  const replacement = models ? pickAvailableModel(provider, models, model) : null;
  if (replacement) {
    replacementCache.set(`${provider}:${keyHash(key)}:${model}`, { at: Date.now(), model: replacement });
    logger.warn(`[ai] ${provider} model "${model}" is not available for this key — using "${replacement}"`);
  }
  return replacement;
}

function cachedReplacement(provider, key, model) {
  const hit = replacementCache.get(`${provider}:${keyHash(key)}:${model}`);
  return fresh(hit) ? hit.model : model;
}

// One raw completion against a specific provider. Returns the text.
async function callProvider({ provider, key, model, sys, user, json, maxTokens }) {
  if (provider === 'anthropic') {
    const { data } = await axios.post(
      'https://api.anthropic.com/v1/messages',
      {
        model,
        max_tokens: maxTokens,
        system: sys,
        messages: [{ role: 'user', content: user }],
      },
      {
        headers: {
          'x-api-key': key,
          'anthropic-version': '2023-06-01',
          'content-type': 'application/json',
        },
        timeout: 60_000,
      },
    );
    return (data?.content || []).map((b) => b.text || '').join('').trim();
  }
  // Groq — OpenAI-compatible chat completions.
  const { data } = await axios.post(
    'https://api.groq.com/openai/v1/chat/completions',
    {
      model,
      max_tokens: maxTokens,
      messages: [
        { role: 'system', content: sys },
        { role: 'user', content: user },
      ],
      ...(json ? { response_format: { type: 'json_object' } } : {}),
    },
    {
      headers: {
        authorization: `Bearer ${key}`,
        'content-type': 'application/json',
      },
      timeout: 60_000,
    },
  );
  return (data?.choices?.[0]?.message?.content || '').trim();
}

function parseJson(text) {
  const cleaned = text
    .replace(/^```(?:json)?/i, '')
    .replace(/```$/, '')
    .trim();
  try {
    return JSON.parse(cleaned);
  } catch {
    const m = cleaned.match(/\{[\s\S]*\}/);
    return m ? JSON.parse(m[0]) : null;
  }
}

/**
 * Run one chat completion. Tries the preferred provider (Anthropic),
 * and if it fails for ANY reason — rate limit, outage, bad key — it
 * automatically falls back to Groq when a Groq key is configured. A model
 * the key can't use is first swapped for one it can, on the same
 * provider. When `json` is true we instruct the model to return a single
 * JSON object and parse it. Returns { provider, model, text } or
 * { provider, model, data }.
 */
export async function runAi(company, { system, user, json = false, maxTokens = 1200 }) {
  const candidates = providerCandidates(company);
  if (candidates.length === 0) throw new AiNotConfiguredError();

  const override = (company?.aiModel || '').trim();
  const sys = json
    ? `${system}\n\nRespond with ONLY a single valid JSON object — no prose, no markdown fences.`
    : system;

  const attempts = [];
  for (const { provider, key } of candidates) {
    let model = cachedReplacement(provider, key, modelFor(provider, override));
    try {
      const request = { provider, key, sys, user, json, maxTokens };
      let text;
      try {
        text = await callProvider({ ...request, model });
      } catch (err) {
        if (!isModelUnavailable(err)) throw err;
        const replacement = await resolveUnavailableModel(provider, key, model);
        if (!replacement) throw err;
        model = replacement;
        text = await callProvider({ ...request, model });
      }
      if (!json) return { provider, model, text };
      const parsed = parseJson(text);
      if (!parsed) {
        throw Object.assign(
          new Error('The AI returned an unexpected response.'),
          { status: 502 },
        );
      }
      return { provider, model, data: parsed };
    } catch (err) {
      attempts.push({ provider, model, err });
      // Try the next provider (e.g. Groq) if one remains.
    }
  }
  throw new AiRequestError(attempts);
}

// What went wrong with one provider, in words the merchant can act on.
function providerErrorMessage(provider, model, err) {
  const status = err.response?.status;
  const apiMsg = err.response?.data?.error?.message || '';
  const name = PROVIDER_LABEL[provider] || 'The AI';
  if (isModelUnavailable(err)) {
    return provider === 'groq'
      ? `The model "${model}" isn't available on Groq for this key. Clear "AI model" in Settings → AI to use the default, or set a current Groq model such as openai/gpt-oss-120b.`
      : `The model "${model}" isn't available for this Anthropic key. Clear "AI model" in Settings → AI to use the default, or set one your key can use, e.g. claude-sonnet-4-6 or claude-haiku-4-5.`;
  }
  if (status === 401 || status === 403) {
    return `${name} rejected the API key. Check it in Settings → AI.`;
  }
  if (status === 429) return `${name} rate limit reached. Wait a moment and retry.`;
  if (err.code === 'ECONNABORTED') return `${name} timed out. Try again.`;
  return apiMsg || err.message || 'AI request failed.';
}

// Friendly error → message translator so the UI shows something useful
// (bad key, rate limit, etc.) instead of a raw stack.
export function aiErrorMessage(err) {
  if (err instanceof AiNotConfiguredError) return err.message;
  if (err instanceof AiRequestError) {
    if (err.attempts.length === 1) {
      const { provider, model, err: e } = err.attempts[0];
      return providerErrorMessage(provider, model, e);
    }
    return err.attempts
      .map(({ provider, model, err: e }, i) =>
        `${PROVIDER_LABEL[provider]}${i > 0 ? ' (fallback)' : ''}: ${providerErrorMessage(provider, model, e)}`,
      )
      .join(' — ');
  }
  return providerErrorMessage(null, '', err);
}
