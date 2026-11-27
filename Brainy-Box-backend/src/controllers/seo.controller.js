import { asyncHandler } from '../middleware/asyncHandler.js';
import { Company } from '../models/company.model.js';
import { PageContent } from '../models/pageContent.model.js';
import { getActiveCompany } from '../utils/tenantContext.js';
import { config } from '../config/env.js';
import {
  PAGE_SCHEMAS,
  getPageSchema,
  mergeSectionsWithSchema,
} from '../services/pageSchema.registry.js';
import {
  runAi,
  aiProviderFor,
  aiErrorMessage,
} from '../services/aiAssist.service.js';
import { getPageSpeed } from '../services/pageSpeed.service.js';
import { validateJsonLdOrThrow } from '../utils/jsonLd.js';

function activeCompanyId(req) {
  const company =
    req.activeCompany || getActiveCompany() || req.user?.activeCompany;
  if (!company) {
    const err = new Error('No active company');
    err.status = 400;
    throw err;
  }
  return String(company._id || company.id || company);
}

// Storefront base URL for building page URLs (speed checks + AI context).
function storefrontBaseUrl(company) {
  if (process.env.STOREFRONT_URL) return process.env.STOREFRONT_URL.replace(/\/$/, '');
  const base = config.tenancy?.baseDomain;
  if (base && company?.slug) return `https://${company.slug}.${base}`;
  if (base) return `https://shop.${base}`;
  return '';
}

// Pages that have a real public URL (skip chrome + system 404).
function publicPages() {
  return PAGE_SCHEMAS.filter(
    (p) => p.routePath && p.routePath !== '__chrome__' && p.routePath !== '/404',
  );
}

// Pull the human-readable text out of a page's sections so the AI has
// real context (titles, subtitles, bodies) without the whole JSON.
function pageTextSummary(slug, sections) {
  const schema = getPageSchema(slug);
  if (!schema) return '';
  const parts = [];
  for (const section of schema.sections) {
    const data = sections?.[section.id] || {};
    for (const field of section.fields) {
      if (!['text', 'textarea', 'richtext'].includes(field.type)) continue;
      const v = data[field.key];
      if (typeof v === 'string' && v.trim()) {
        const clean = v.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
        if (clean) parts.push(clean);
      }
    }
  }
  return parts.join(' • ').slice(0, 1500);
}

function seoStatus(seo) {
  const has = (s) => !!(s && String(s).trim());
  const filled = [has(seo?.title), has(seo?.description), has(seo?.keywords)].filter(
    Boolean,
  ).length;
  if (filled === 0) return 'missing';
  if (filled < 3) return 'partial';
  return 'complete';
}

// GET /api/seo — overview of every page's SEO + provider status.
export const getSeoOverview = asyncHandler(async (req, res) => {
  const companyId = activeCompanyId(req);
  const company = await Company.findById(companyId);
  const base = storefrontBaseUrl(company);

  const docs = await PageContent.find({ companyId }).lean();
  const bySlug = new Map(docs.map((d) => [d.slug, d]));

  const items = publicPages().map((p) => {
    const doc = bySlug.get(p.slug);
    const seo = doc?.seo || {};
    return {
      slug: p.slug,
      title: doc?.title || p.title,
      routePath: p.routePath,
      url: base ? `${base}${p.routePath === '/' ? '' : p.routePath}` : '',
      seo: {
        title: seo.title || '',
        description: seo.description || '',
        keywords: seo.keywords || '',
        ogImageUrl: seo.ogImageUrl || '',
        customJsonLd: seo.customJsonLd || '',
      },
      status: seoStatus(seo),
      updatedAt: doc?.updatedAt || null,
    };
  });

  const summary = {
    total: items.length,
    complete: items.filter((i) => i.status === 'complete').length,
    partial: items.filter((i) => i.status === 'partial').length,
    missing: items.filter((i) => i.status === 'missing').length,
  };

  res.json({
    items,
    summary,
    aiProvider: aiProviderFor(company), // 'anthropic' | 'groq' | null
    storefrontBaseUrl: base,
    seoLocation: company?.seoLocation || '',
  });
});

// PUT /api/seo/:slug — save SEO fields for one page.
export const updatePageSeo = asyncHandler(async (req, res) => {
  const companyId = activeCompanyId(req);
  const slug = String(req.params.slug || '').toLowerCase();
  const schema = getPageSchema(slug);
  if (!schema) return res.status(404).json({ error: 'Unknown page.' });

  const body = req.body?.seo || req.body || {};
  const seo = {
    title: String(body.title || '').slice(0, 70),
    description: String(body.description || '').slice(0, 180),
    keywords: String(body.keywords || '').slice(0, 400),
    ogImageUrl: String(body.ogImageUrl || ''),
    // Validate + normalize any pasted custom JSON-LD (throws 400 on bad
    // input). Empty → '' (the auto-generated markup still applies).
    customJsonLd: validateJsonLdOrThrow(body.customJsonLd),
  };

  const doc = await PageContent.findOneAndUpdate(
    { companyId, slug },
    {
      $set: { seo },
      $setOnInsert: {
        companyId,
        slug,
        kind: 'fixed',
        title: schema.title,
        routePath: schema.routePath,
        category: schema.category,
      },
    },
    { new: true, upsert: true, setDefaultsOnInsert: true, runValidators: true },
  );

  res.json({ slug, seo: doc.seo });
});

// POST /api/seo/translate-bn — generate SEO-friendly BANGLA content for
// a single field from its English source. This is NOT a literal
// translation: the AI writes natural, search-optimised Bangla copy that
// conveys the same meaning, sized to the field type. Used by the page
// editor's বাংলা mode (per-field + "generate all").
// Body: { text, fieldLabel, fieldType, pageTitle, sectionTitle }
export const translateToBangla = asyncHandler(async (req, res) => {
  const companyId = activeCompanyId(req);
  const company = await Company.findById(companyId);

  const {
    text = '',
    fieldLabel = '',
    fieldType = 'text',
    pageTitle = '',
    sectionTitle = '',
  } = req.body || {};

  const source = String(text || '').trim();
  // No English source is allowed — the AI then writes FRESH Bangla SEO
  // copy for the field from the page/section/field context instead.

  // Length / format guidance mirrors writeCopy so Bangla output fits the
  // same field. Richtext keeps simple HTML tags; everything else is plain.
  const label = String(fieldLabel).toLowerCase();
  let lengthRule;
  let formatRule =
    'Return ONLY the Bangla copy as plain text — no quotes, no preamble, no markdown, no English.';
  if (fieldType === 'richtext') {
    lengthRule = '2-4 short paragraphs.';
    formatRule =
      'Return simple HTML using only <p>, <h3>, <ul>, <li>, <strong>, <em> tags — content in Bangla. No <html>/<body>, no markdown fences, no English.';
  } else if (fieldType === 'textarea') {
    lengthRule = '1-3 short sentences.';
  } else if (/(button|cta|label|eyebrow|tag)/.test(label)) {
    lengthRule = 'A punchy 1-4 word Bangla call to action.';
  } else if (/(title|heading|headline)/.test(label)) {
    lengthRule = 'A short, catchy Bangla heading (max ~8 words).';
  } else {
    lengthRule = 'One short Bangla line.';
  }

  const system =
    'You are an expert Bangla (Bengali) e-commerce copywriter for a warm, ' +
    'playful kids & baby toy brand in Bangladesh. ' +
    (source
      ? 'From the English source, write NATURAL, SEO-friendly Bangla copy that ' +
        'conveys the same meaning — NOT a word-for-word translation. '
      : 'Write NATURAL, SEO-friendly Bangla copy for the described field from ' +
        'scratch. ') +
    'Use everyday Bangladeshi Bangla that parents actually search and read. ' +
    'Keep any product/brand names as-is. ' +
    `${formatRule} Length: ${lengthRule}`;

  const instruction = String(req.body?.instruction || '').trim();
  const user =
    `Brand: ${company?.name || 'the store'}` +
    (company?.seoLocation ? ` (serves ${company.seoLocation})` : '') +
    `.\nPage: "${pageTitle}". Section: "${sectionTitle}". Field: "${fieldLabel}".\n` +
    (source
      ? `English source:\n"""${source.slice(0, 2500)}"""\n`
      : 'There is no English text for this field — write fresh Bangla copy that ' +
        'fits the field.\n') +
    (instruction ? `Extra instruction from the merchant: ${instruction}\n` : '') +
    'Write the Bangla version now.';

  try {
    const { provider, text: out } = await runAi(company, {
      system,
      user,
      json: false,
      maxTokens: fieldType === 'richtext' ? 1500 : 400,
    });
    const cleaned = String(out || '')
      .replace(/^```(?:html)?\s*/i, '')
      .replace(/```$/, '')
      .replace(/^["'\s]+|["'\s]+$/g, (m) => (/\s/.test(m) ? m.trim() : ''))
      .trim();
    res.json({ provider, text: cleaned });
  } catch (err) {
    res.status(err.status || 502).json({ error: aiErrorMessage(err) });
  }
});

// POST /api/seo/defaults/suggest — AI writes the store-wide SEO
// defaults (homepage/site title, description, keywords) used as the
// fallback for every page.
export const suggestStoreSeoDefaults = asyncHandler(async (req, res) => {
  const companyId = activeCompanyId(req);
  const company = await Company.findById(companyId);

  const system =
    'You are a senior SEO strategist for an e-commerce kids/baby toy brand. ' +
    'Write the store-wide DEFAULT metadata (used on the homepage + as the ' +
    'fallback for every page). Title ≤ 60 chars, includes the brand + primary ' +
    'value. Meta description ≤ 155 chars, compelling, action-oriented. Keywords: ' +
    '8-12 comma-separated head + long-tail + local terms.' +
    (company?.seoLocation
      ? ` The store primarily serves ${company.seoLocation} — weave in local intent.`
      : '');

  const user =
    `Store name: ${company?.name || 'the store'}.\n` +
    (company?.storefrontTagline ? `Tagline: ${company.storefrontTagline}.\n` : '') +
    'Return JSON: {"title": string, "description": string, "keywords": string}.';

  try {
    const { provider, data } = await runAi(company, {
      system,
      user,
      json: true,
      maxTokens: 500,
    });
    res.json({
      provider,
      suggestion: {
        title: String(data.title || '').slice(0, 70),
        description: String(data.description || '').slice(0, 180),
        keywords: String(data.keywords || '').slice(0, 400),
      },
    });
  } catch (err) {
    res.status(err.status || 502).json({ error: aiErrorMessage(err) });
  }
});

// POST /api/seo/write — AI writes/improves copy for one content field.
// Body: { pageTitle, sectionTitle, fieldLabel, fieldType, current, instruction }
export const writeCopy = asyncHandler(async (req, res) => {
  const companyId = activeCompanyId(req);
  const company = await Company.findById(companyId);

  const {
    pageTitle = '',
    sectionTitle = '',
    fieldLabel = '',
    fieldType = 'text',
    current = '',
    instruction = '',
  } = req.body || {};

  // Length + format guidance from the field type/label.
  const label = String(fieldLabel).toLowerCase();
  let lengthRule;
  let formatRule = 'Return ONLY the copy as plain text — no quotes, no preamble, no markdown.';
  if (fieldType === 'richtext') {
    lengthRule = '2-4 short paragraphs.';
    formatRule =
      'Return simple HTML using only <p>, <h3>, <ul>, <li>, <strong>, <em> tags. No <html>/<body>, no markdown fences.';
  } else if (fieldType === 'textarea') {
    lengthRule = '1-3 short sentences.';
  } else if (/(button|cta|label|eyebrow|tag)/.test(label)) {
    lengthRule = 'A punchy 1-4 word call to action.';
  } else if (/(title|heading|headline)/.test(label)) {
    lengthRule = 'A short, catchy heading (max ~8 words).';
  } else {
    lengthRule = 'One short line.';
  }

  const mode = String(current).trim()
    ? 'Improve / rewrite the EXISTING text to be more compelling while keeping its meaning.'
    : 'Write fresh copy from scratch.';

  const system =
    'You are an expert e-commerce copywriter for a warm, playful kids & baby ' +
    'toy brand. Write clear, friendly, conversion-focused storefront copy. ' +
    `${formatRule} Length: ${lengthRule}`;

  const user =
    `Brand: ${company?.name || 'the store'}` +
    (company?.seoLocation ? ` (serves ${company.seoLocation})` : '') +
    `.\nPage: "${pageTitle}". Section: "${sectionTitle}". Field: "${fieldLabel}".\n` +
    `${mode}\n` +
    (current ? `Existing text:\n"""${String(current).slice(0, 2000)}"""\n` : '') +
    (instruction ? `Extra instruction from the merchant: ${instruction}\n` : '') +
    'Write the copy now.';

  try {
    const { provider, text } = await runAi(company, {
      system,
      user,
      json: false,
      maxTokens: fieldType === 'richtext' ? 1200 : 300,
    });
    // Strip wrapping quotes / stray fences the model sometimes adds.
    const cleaned = String(text || '')
      .replace(/^```(?:html)?\s*/i, '')
      .replace(/```$/, '')
      .replace(/^["'\s]+|["'\s]+$/g, (m) => (/\s/.test(m) ? m.trim() : ''))
      .trim();
    res.json({ provider, text: cleaned });
  } catch (err) {
    res.status(err.status || 502).json({ error: aiErrorMessage(err) });
  }
});

// POST /api/seo/:slug/suggest — AI proposes title/description/keywords.
export const suggestPageSeo = asyncHandler(async (req, res) => {
  const companyId = activeCompanyId(req);
  const slug = String(req.params.slug || '').toLowerCase();
  const schema = getPageSchema(slug);
  if (!schema) return res.status(404).json({ error: 'Unknown page.' });

  const company = await Company.findById(companyId);
  const doc = await PageContent.findOne({ companyId, slug }).lean();
  const sections = mergeSectionsWithSchema(slug, doc?.sections);
  const pageText = pageTextSummary(slug, sections);
  const location = company?.seoLocation || '';

  const system =
    'You are a senior SEO strategist for an e-commerce kids/baby toy brand. ' +
    'Write concise, compelling, keyword-rich metadata that improves Google ' +
    'rankings and click-through. Title ≤ 60 characters. Meta description ≤ ' +
    '155 characters, action-oriented, includes the primary keyword. Keywords: ' +
    '6-10 comma-separated, mixing head + long-tail terms.' +
    (location
      ? ` The store primarily serves ${location} — include relevant local/geo intent where natural.`
      : '');

  const user =
    `Page: "${doc?.title || schema.title}" (URL path ${schema.routePath}).\n` +
    `Brand: ${company?.name || 'the store'}.\n` +
    `Page content summary: ${pageText || '(no custom content yet)'}\n\n` +
    'Return JSON: {"title": string, "description": string, "keywords": string, "rationale": string}. ' +
    'rationale = one short sentence on why this metadata helps.';

  try {
    const { provider, data } = await runAi(company, {
      system,
      user,
      json: true,
      maxTokens: 600,
    });
    res.json({
      provider,
      suggestion: {
        title: String(data.title || '').slice(0, 70),
        description: String(data.description || '').slice(0, 180),
        keywords: String(data.keywords || '').slice(0, 400),
        rationale: String(data.rationale || ''),
      },
    });
  } catch (err) {
    res.status(err.status || 502).json({ error: aiErrorMessage(err) });
  }
});

// POST /api/seo/speed/analyze  { result } — AI reads a PageSpeed result
// and returns prioritised, plain-English fixes. The frontend passes the
// result it already fetched so we don't re-run PageSpeed.
export const analyzeSpeed = asyncHandler(async (req, res) => {
  const companyId = activeCompanyId(req);
  const company = await Company.findById(companyId);
  const r = req.body?.result;
  if (!r || !r.scores) {
    return res.status(400).json({ error: 'Run a speed test first.' });
  }

  const compact = {
    strategy: r.strategy,
    scores: r.scores,
    metrics: Object.fromEntries(
      Object.entries(r.metrics || {}).map(([k, v]) => [k, v?.value || v]),
    ),
    opportunities: (r.opportunities || []).slice(0, 10).map((o) => ({
      title: o.title,
      savingsMs: o.savingsMs,
      savingsKB: o.savingsBytes ? Math.round(o.savingsBytes / 1024) : 0,
    })),
    diagnostics: (r.diagnostics || []).slice(0, 10).map((d) => ({
      title: d.title,
      value: d.displayValue,
    })),
  };

  const system =
    'You are a web performance engineer. The store runs a Next.js storefront ' +
    '(React, next/image, ISR) behind nginx. Read this Lighthouse / PageSpeed ' +
    'result and explain, in plain language a shop owner understands, what is ' +
    'slowing the site and exactly what to do — ordered by impact. Be concrete ' +
    '(e.g. "compress hero image", "enable caching headers", "reduce JS on X"). ' +
    'Where a fix is technical, say what to tell a developer.\n\n' +
    'Return JSON: {"summary": string, "verdict": "good"|"needs-work"|"poor", ' +
    '"fixes": [{"title": string, "detail": string, "impact": "high"|"medium"|"low", ' +
    '"who": "owner"|"developer"}]}. 4-8 fixes, highest impact first.';

  try {
    const { provider, data } = await runAi(company, {
      system,
      user: `PageSpeed result (${r.strategy}):\n${JSON.stringify(compact, null, 1)}`,
      json: true,
      maxTokens: 1500,
    });
    res.json({
      provider,
      analysis: {
        summary: String(data.summary || ''),
        verdict: ['good', 'needs-work', 'poor'].includes(data.verdict)
          ? data.verdict
          : 'needs-work',
        fixes: Array.isArray(data.fixes)
          ? data.fixes.map((f) => ({
              title: String(f.title || ''),
              detail: String(f.detail || ''),
              impact: ['high', 'medium', 'low'].includes(f.impact)
                ? f.impact
                : 'medium',
              who: f.who === 'developer' ? 'developer' : 'owner',
            }))
          : [],
      },
    });
  } catch (err) {
    res.status(err.status || 502).json({ error: aiErrorMessage(err) });
  }
});

// POST /api/seo/speed  { url?, strategy? } — PageSpeed Insights.
export const getSeoSpeed = asyncHandler(async (req, res) => {
  const companyId = activeCompanyId(req);
  const company = await Company.findById(companyId);
  const base = storefrontBaseUrl(company);
  const url = String(req.body?.url || base || '').trim();
  if (!url) {
    return res
      .status(400)
      .json({ error: 'No storefront URL is configured to test.' });
  }
  const strategy = req.body?.strategy === 'desktop' ? 'desktop' : 'mobile';
  const creds = company.decryptCreds();
  try {
    const result = await getPageSpeed(url, {
      apiKey: creds.pagespeedApiKey || undefined,
      strategy,
    });
    res.json(result);
  } catch (err) {
    const status = err.response?.status;
    const msg =
      status === 429
        ? 'PageSpeed rate limit reached. Add a free Google API key in Settings → AI for higher limits.'
        : err.response?.data?.error?.message ||
          'Could not measure speed for that URL.';
    res.status(502).json({ error: msg });
  }
});
