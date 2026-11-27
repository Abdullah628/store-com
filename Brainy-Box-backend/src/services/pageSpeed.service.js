import axios from 'axios';

// Google PageSpeed Insights (free). Returns the Lighthouse performance
// score + Core Web Vitals + the top opportunities to improve. A key is
// optional (raises rate limits); without one Google still answers a
// modest number of requests per day.

export async function getPageSpeed(url, { apiKey, strategy = 'mobile' } = {}) {
  const params = {
    url,
    strategy,
    category: ['performance', 'seo', 'accessibility', 'best-practices'],
  };
  if (apiKey) params.key = apiKey;

  const { data } = await axios.get(
    'https://www.googleapis.com/pagespeedonline/v5/runPagespeed',
    { params, timeout: 60_000, paramsSerializer: { indexes: null } },
  );

  const lh = data?.lighthouseResult || {};
  const cats = lh.categories || {};
  const audits = lh.audits || {};

  const score = (c) =>
    cats[c]?.score != null ? Math.round(cats[c].score * 100) : null;

  // Top improvement opportunities (audits with a measurable time saving).
  const opportunities = Object.values(audits)
    .filter(
      (a) =>
        a?.details?.type === 'opportunity' &&
        (a.details.overallSavingsMs || 0) > 50,
    )
    .sort(
      (a, b) =>
        (b.details.overallSavingsMs || 0) - (a.details.overallSavingsMs || 0),
    )
    .map((a) => ({
      id: a.id,
      title: a.title,
      description: a.description,
      savingsMs: Math.round(a.details.overallSavingsMs || 0),
      savingsBytes: Math.round(a.details.overallSavingsBytes || 0),
    }));

  // Diagnostics — non-timed findings worth surfacing (e.g. main-thread
  // work, DOM size, cache policy). Score < 0.9 = room to improve.
  const diagnostics = Object.values(audits)
    .filter(
      (a) =>
        a?.details?.type === 'table' &&
        a.scoreDisplayMode !== 'informative' &&
        typeof a.score === 'number' &&
        a.score < 0.9,
    )
    .map((a) => ({
      id: a.id,
      title: a.title,
      description: a.description,
      displayValue: a.displayValue || '',
      score: a.score,
    }));

  // What's already passing — so the merchant sees the wins too.
  const passed = Object.values(audits)
    .filter((a) => a?.score === 1 && a.scoreDisplayMode === 'binary')
    .map((a) => ({ id: a.id, title: a.title }));

  const metric = (id) => ({
    value: audits[id]?.displayValue || null,
    score: audits[id]?.score != null ? Math.round(audits[id].score * 100) : null,
  });

  return {
    strategy,
    fetchedUrl: lh.finalUrl || url,
    scores: {
      performance: score('performance'),
      seo: score('seo'),
      accessibility: score('accessibility'),
      bestPractices: score('best-practices'),
    },
    metrics: {
      firstContentfulPaint: metric('first-contentful-paint'),
      largestContentfulPaint: metric('largest-contentful-paint'),
      totalBlockingTime: metric('total-blocking-time'),
      cumulativeLayoutShift: metric('cumulative-layout-shift'),
      speedIndex: metric('speed-index'),
      interactive: metric('interactive'),
      serverResponseTime: metric('server-response-time'),
    },
    opportunities,
    diagnostics,
    passedCount: passed.length,
    passed: passed.slice(0, 12),
  };
}
