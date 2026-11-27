import { asyncHandler } from '../middleware/asyncHandler.js';
import { Company } from '../models/company.model.js';
import { PageContent } from '../models/pageContent.model.js';
import { getActiveCompany } from '../utils/tenantContext.js';
import { buildDashboard } from '../services/analytics.service.js';
import { PAGE_SCHEMAS } from '../services/pageSchema.registry.js';
import { runAi, aiProviderFor, aiErrorMessage } from '../services/aiAssist.service.js';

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

// Common AI output contract — the UI renders all analyses the same way.
const RESULT_SHAPE =
  'Return JSON: {"summary": string, "highlights": string[], ' +
  '"actions": [{"title": string, "detail": string, "priority": "high"|"medium"|"low"}]}. ' +
  '3-6 highlights, 3-6 actions, ordered most-impactful first.';

async function loadCompany(req) {
  return Company.findById(activeCompanyId(req));
}

async function respondAi(res, company, { system, user }) {
  try {
    const { provider, data } = await runAi(company, {
      system: `${system}\n\n${RESULT_SHAPE}`,
      user,
      json: true,
      maxTokens: 1400,
    });
    res.json({
      provider,
      result: {
        summary: String(data.summary || ''),
        highlights: Array.isArray(data.highlights) ? data.highlights.map(String) : [],
        actions: Array.isArray(data.actions)
          ? data.actions.map((a) => ({
              title: String(a.title || ''),
              detail: String(a.detail || ''),
              priority: ['high', 'medium', 'low'].includes(a.priority)
                ? a.priority
                : 'medium',
            }))
          : [],
      },
    });
  } catch (err) {
    res.status(err.status || 502).json({ error: aiErrorMessage(err) });
  }
}

// GET /api/ai-analysis/context — what's available so the UI can guide.
export const getAnalysisContext = asyncHandler(async (req, res) => {
  const company = await loadCompany(req);
  res.json({
    aiProvider: aiProviderFor(company),
    seoLocation: company?.seoLocation || '',
    facebookConnected: !!(company?.facebookEnabled && company?.facebookPageAccessToken),
    instagramConnected: !!(company?.instagramEnabled && company?.instagramAccessToken),
  });
});

// POST /api/ai-analysis/sales — monthly sales + product strategy.
export const analyzeSales = asyncHandler(async (req, res) => {
  const company = await loadCompany(req);

  // Last 30 days vs the prior 30 (buildDashboard derives the previous
  // period + deltas from the range).
  const now = new Date();
  const end = now.toISOString();
  const start = new Date(now.getTime() - 30 * 86400_000).toISOString();
  const dash = await buildDashboard({ startDate: start, endDate: end });

  const context = {
    period: 'last 30 days vs previous 30 days',
    totals: dash.totals,
    deltas: dash.deltas,
    topProducts: (dash.topProducts || []).slice(0, 12).map((p) => ({
      name: p.name,
      unitsSold: p.qty,
      revenue: p.revenue,
    })),
    lowStock: (dash.lowStockProducts || []).slice(0, 12).map((p) => ({
      name: p.name,
      stock: p.stock ?? p.stockQuantity,
    })),
    inventory: dash.inventory || null,
  };

  await respondAi(res, company, {
    system:
      'You are a sharp retail business analyst for an online kids/baby toy ' +
      'store. Analyse the sales data: spot trends, winners, and risks. ' +
      'Recommend which products to promote, restock, bundle, or add to the ' +
      'catalogue, and concrete moves to grow revenue + profit. Be specific ' +
      'and reference the numbers.',
    user: `Sales data (BDT):\n${JSON.stringify(context, null, 1)}`,
  });
});

// POST /api/ai-analysis/seo — prioritised SEO fixes.
export const analyzeSeo = asyncHandler(async (req, res) => {
  const company = await loadCompany(req);
  const companyId = String(company._id);
  const docs = await PageContent.find({ companyId }).lean();
  const bySlug = new Map(docs.map((d) => [d.slug, d]));

  const pages = PAGE_SCHEMAS.filter(
    (p) => p.routePath && p.routePath !== '__chrome__' && p.routePath !== '/404',
  ).map((p) => {
    const seo = bySlug.get(p.slug)?.seo || {};
    return {
      page: p.title,
      path: p.routePath,
      hasTitle: !!seo.title,
      hasDescription: !!seo.description,
      keywords: seo.keywords || '',
    };
  });

  await respondAi(res, company, {
    system:
      'You are an SEO consultant. Review the per-page SEO completeness + ' +
      'keywords for this store' +
      (company?.seoLocation ? ` serving ${company.seoLocation}` : '') +
      '. Prioritise what to fix first for the biggest organic-traffic gains, ' +
      'flag thin/missing metadata, and suggest target keyword themes.',
    user: `Pages:\n${JSON.stringify(pages, null, 1)}`,
  });
});

// POST /api/ai-analysis/ranking — Google ranking strategy.
export const analyzeRanking = asyncHandler(async (req, res) => {
  const company = await loadCompany(req);
  const companyId = String(company._id);
  const docs = await PageContent.find({ companyId }, { slug: 1, seo: 1 }).lean();
  const keywords = docs
    .map((d) => d.seo?.keywords)
    .filter(Boolean)
    .join('; ');

  await respondAi(res, company, {
    system:
      'You are a Google SEO/ranking strategist. Based on the store’s current ' +
      'target keywords + location, recommend the keywords most worth ranking ' +
      'for (head + long-tail + local intent) and the on-page, content, and ' +
      'authority actions to climb the rankings. Be concrete and prioritised. ' +
      'Note clearly that this is strategic guidance — live rank tracking ' +
      'needs Google Search Console or a rank API to be connected.',
    user:
      `Store: ${company?.name || ''}. Location: ${company?.seoLocation || 'not set'}.\n` +
      `Current keywords across pages: ${keywords || '(none set yet)'}`,
  });
});

// POST /api/ai-analysis/social — organic FB/IG/search lead growth.
export const analyzeSocial = asyncHandler(async (req, res) => {
  const company = await loadCompany(req);
  const fb = !!(company?.facebookEnabled && company?.facebookPageAccessToken);
  const ig = !!(company?.instagramEnabled && company?.instagramAccessToken);

  await respondAi(res, company, {
    system:
      'You are a social + organic growth strategist for a kids/baby toy ' +
      'brand. Advise how to grow organic leads from Facebook, Instagram, ' +
      'Google search, and AI search (ChatGPT/Perplexity citations). Give a ' +
      'content calendar direction, post types that convert, and SEO/structured-' +
      'data moves that help AI assistants cite the store. Tailor to the ' +
      'connection status — if a channel is not connected, include the value ' +
      'of connecting it for data-driven analysis.',
    user:
      `Store: ${company?.name || ''}. Location: ${company?.seoLocation || 'not set'}.\n` +
      `Facebook connected: ${fb}. Instagram connected: ${ig}.`,
  });
});
