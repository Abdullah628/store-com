// Fake / social-proof metrics helpers, shared by product engagement + blog.
//
// Each item (product or blog post) carries its own inflated numbers that are
// ADDED to the real counts wherever counts are displayed (storefront + portal).
// The numbers are seeded once with a plausible random value so a brand-new
// store doesn't look empty, and remain fully merchant-editable (or toggled off).

// A plausible random integer in [min, max].
function randBetween(min, max) {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

// Random seed values. Tuned so items look "socially proven" but believable —
// more views than impressions-shown, far fewer reactions than views.
export function randomFakeSeed() {
  const views = randBetween(120, 900);
  return {
    fakeViews: views,
    fakeImpressions: randBetween(views, views * 3),
    fakeReactions: randBetween(5, Math.max(6, Math.round(views / 12))),
  };
}

// Given a doc's fake fields, return the amount to ADD to each real metric.
// Zero everything when the overlay is disabled.
export function fakeOverlay(doc) {
  if (!doc || doc.fakeEnabled === false) {
    return { views: 0, impressions: 0, reactions: 0 };
  }
  return {
    views: Number(doc.fakeViews) || 0,
    impressions: Number(doc.fakeImpressions) || 0,
    reactions: Number(doc.fakeReactions) || 0,
  };
}

// Combine a real count with its fake overlay for display.
export function withFake(real, fake) {
  return Math.max(0, Number(real) || 0) + Math.max(0, Number(fake) || 0);
}
