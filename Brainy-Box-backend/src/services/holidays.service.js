import axios from 'axios';
import { cacheable } from '../utils/cache.js';
import { logger } from '../utils/logger.js';
import { getExtraHolidays } from './holidaysExtra.js';

// Nager.Date — free, no key, returns public holidays for a year/country.
// https://date.nager.at  — endpoint: /api/v3/PublicHolidays/{year}/{code}
const NAGER_BASE = 'https://date.nager.at/api/v3';
const TTL_SECONDS = 24 * 60 * 60; // 1 day — holidays don't change mid-year

// Country list is shared across tenants — fetched once per process via the
// `bare: true` cache flag.
export async function listSupportedCountries() {
  return cacheable(
    'holidays:countries',
    TTL_SECONDS,
    async () => {
      const { data } = await axios.get(`${NAGER_BASE}/AvailableCountries`, {
        timeout: 10_000,
      });
      return Array.isArray(data)
        ? data.map((c) => ({ code: c.countryCode, name: c.name }))
        : [];
    },
    { bare: true },
  );
}

// Per (country, year). Result shape mirrors Nager's payload but trimmed to
// what the picker actually needs.
export async function listHolidays(countryCode = 'BD', year) {
  const y = Number(year) || new Date().getUTCFullYear();
  const code = String(countryCode || 'BD').toUpperCase();
  return cacheable(
    `holidays:${code}:${y}`,
    TTL_SECONDS,
    async () => {
      let nager = [];
      try {
        const { data } = await axios.get(
          `${NAGER_BASE}/PublicHolidays/${y}/${code}`,
          { timeout: 10_000 },
        );
        if (Array.isArray(data)) {
          nager = data.map((h) => ({
            date: h.date, // YYYY-MM-DD
            name: h.localName || h.name,
            englishName: h.name,
            countryCode: h.countryCode || code,
            fixed: !!h.fixed,
            global: !!h.global,
            types: Array.isArray(h.types) ? h.types : [],
          }));
        }
      } catch (err) {
        logger.warn(
          `[holidays] fetch failed (${code}/${y}): ${err.message}`,
        );
        // Continue with an empty Nager list — we still want to surface
        // the curated religious extras when the upstream is flaky.
      }
      // Merge in curated religious / cultural holidays the upstream
      // doesn't carry (e.g. Eid, Puja, Buddha Purnima for BD). Dedup
      // by (date + lowercase name) so a coincidental Nager entry for
      // the same observance doesn't double-up.
      const extras = getExtraHolidays(code, y);
      const seen = new Set(
        nager.map((h) => `${h.date}|${(h.name || '').toLowerCase()}`),
      );
      for (const e of extras) {
        const key = `${e.date}|${(e.name || '').toLowerCase()}`;
        if (!seen.has(key)) {
          nager.push(e);
          seen.add(key);
        }
      }
      // Sort by date so the merged list reads chronologically — the
      // picker shows them in calendar order without re-sorting.
      nager.sort((a, b) => String(a.date).localeCompare(String(b.date)));
      return nager;
    },
    { bare: true },
  );
}
