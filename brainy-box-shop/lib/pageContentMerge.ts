type Section = Record<string, unknown>;

// Apply a section's override map over its defaults: take every key the
// override declares, keep it only when non-empty (empty string = "not
// set" so the default/lower layer wins; empty arrays/0/false are valid,
// except inside a Bangla row, where an empty list means "not translated").
function apply(base: Section, ovr: Section | undefined, skipEmptyArrays = false): Section {
  const merged: Section = { ...base };
  for (const key of Object.keys(ovr || {})) {
    const v = (ovr as Section)[key];
    if (v == null) continue;
    if (typeof v === 'string' && v.trim() === '') continue;
    if (skipEmptyArrays && Array.isArray(v) && v.length === 0) continue;
    merged[key] = v;
  }
  return merged;
}

const isRow = (v: unknown): v is Section => !!v && typeof v === 'object' && !Array.isArray(v);

/**
 * One section of page content: code defaults ← English overrides ← (for
 * বাংলা) Bangla overrides. Empty Bangla fields fall through to the English
 * value, so a partially translated page never goes blank. Repeater lists
 * are merged row by row — Bangla rows mirror the English ones in the
 * editor but usually carry only the translated text, so an untranslated
 * field (an image, a link, picked categories) keeps its English value.
 */
export function mergeSection(def: Section, en: Section, bn: Section | null): Section {
  const merged = apply(def, en);
  if (!bn) return merged;
  const out = apply(merged, bn);
  for (const key of Object.keys(bn)) {
    const enRows = merged[key];
    const bnRows = bn[key];
    if (
      Array.isArray(enRows) && enRows.length && enRows.every(isRow) &&
      Array.isArray(bnRows) && bnRows.length && bnRows.every(isRow)
    ) {
      out[key] = Array.from({ length: Math.max(enRows.length, bnRows.length) }, (_, i) =>
        enRows[i] && bnRows[i] ? apply(enRows[i], bnRows[i], true) : enRows[i] || bnRows[i],
      );
    }
  }
  return out;
}
