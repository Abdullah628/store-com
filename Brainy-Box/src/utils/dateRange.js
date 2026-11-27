export const isoDay = (d) => d.toISOString().slice(0, 10);

export const daysAgo = (n) => {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return d;
};

export const last30Days = () => ({
  startDate: isoDay(daysAgo(29)),
  endDate: isoDay(new Date()),
});

// First day of the current month → today. Used as the default range on
// every page that has a date filter so the operator opens straight into
// "what's happened this month so far". Lazy form (function) so React's
// `useState(thisMonth)` runs it once at mount and never again on
// re-renders.
export const thisMonth = () => {
  const now = new Date();
  const start = new Date(now.getFullYear(), now.getMonth(), 1);
  return {
    startDate: isoDay(start),
    endDate: isoDay(now),
  };
};
