// Soft-archive flag lives on the Woo order's meta_data so the marker
// travels with the order across companies / portals without a separate
// store. The orders UI, analytics aggregators, and per-customer stat
// rebuilds all import from here so "archived = excluded" stays
// consistent across the app.
export const ARCHIVE_META_KEY = '_brainybox_archived';

export function isArchivedOrder(order) {
  return (order?.meta_data || []).some(
    (m) => m.key === ARCHIVE_META_KEY && String(m.value) === '1',
  );
}
