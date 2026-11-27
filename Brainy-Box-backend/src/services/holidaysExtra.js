// Curated religious / cultural holidays for countries whose public-data
// providers (Nager.Date in our case) don't include them.
//
// Why this exists: Nager.Date is the upstream we hit in
// `holidays.service.js`. For BD specifically, its dataset only carries
// the secular public holidays (Independence Day, Victory Day, etc.) and
// LEAVES OUT every Islamic / Hindu / Buddhist / Christian observance
// that follows a lunar or local-religious calendar. Those are exactly
// the dates merchants here run their campaigns on (Eid, Puja, Christmas,
// Buddha Purnima, etc.), so the picker showed a half-empty list.
//
// Dates are taken from the Bangladesh government's published "List of
// Public and Optional Holidays" gazette for each year. Lunar dates are
// scheduled estimates (moon sighting can shift Eid by ±1 day); the
// operator can edit the date in the automation builder after picking.
// Keep this file in sync once a year as the new gazette is published.
//
// Schema matches the Nager-trimmed shape `holidays.service.js` returns
// so the controller can concat without reshape.

const BD_EXTRA = {
  2024: [
    { date: '2024-02-08', name: 'Shab-e-Barat', english: 'Mid-Sha\'ban', types: ['Religious'] },
    { date: '2024-04-07', name: 'Shab-e-Qadr', english: 'Night of Decree', types: ['Religious'] },
    { date: '2024-04-11', name: 'Eid-ul-Fitr', english: 'Eid al-Fitr', types: ['Religious', 'Public'] },
    { date: '2024-04-12', name: 'Eid-ul-Fitr (Day 2)', english: 'Eid al-Fitr — Day 2', types: ['Religious', 'Public'] },
    { date: '2024-04-13', name: 'Eid-ul-Fitr (Day 3)', english: 'Eid al-Fitr — Day 3', types: ['Religious', 'Public'] },
    { date: '2024-04-14', name: 'Pohela Boishakh', english: 'Bengali New Year', types: ['Cultural', 'Public'] },
    { date: '2024-05-22', name: 'Buddha Purnima', english: 'Vesak', types: ['Religious', 'Public'] },
    { date: '2024-06-17', name: 'Eid-ul-Adha', english: 'Eid al-Adha', types: ['Religious', 'Public'] },
    { date: '2024-06-18', name: 'Eid-ul-Adha (Day 2)', english: 'Eid al-Adha — Day 2', types: ['Religious', 'Public'] },
    { date: '2024-07-17', name: 'Ashura', english: 'Day of Ashura', types: ['Religious', 'Public'] },
    { date: '2024-09-16', name: 'Eid-e-Miladunnabi', english: 'Mawlid al-Nabi', types: ['Religious', 'Public'] },
    { date: '2024-10-13', name: 'Durga Puja (Vijaya Dashami)', english: 'Durga Puja', types: ['Religious', 'Public'] },
    { date: '2024-12-25', name: 'Christmas Day', english: 'Christmas', types: ['Religious', 'Public'] },
  ],
  2025: [
    { date: '2025-01-28', name: 'Shab-e-Barat', english: 'Mid-Sha\'ban', types: ['Religious'] },
    { date: '2025-03-27', name: 'Shab-e-Qadr', english: 'Night of Decree', types: ['Religious'] },
    { date: '2025-03-31', name: 'Eid-ul-Fitr', english: 'Eid al-Fitr', types: ['Religious', 'Public'] },
    { date: '2025-04-01', name: 'Eid-ul-Fitr (Day 2)', english: 'Eid al-Fitr — Day 2', types: ['Religious', 'Public'] },
    { date: '2025-04-02', name: 'Eid-ul-Fitr (Day 3)', english: 'Eid al-Fitr — Day 3', types: ['Religious', 'Public'] },
    { date: '2025-04-14', name: 'Pohela Boishakh', english: 'Bengali New Year', types: ['Cultural', 'Public'] },
    { date: '2025-05-11', name: 'Buddha Purnima', english: 'Vesak', types: ['Religious', 'Public'] },
    { date: '2025-06-06', name: 'Eid-ul-Adha', english: 'Eid al-Adha', types: ['Religious', 'Public'] },
    { date: '2025-06-07', name: 'Eid-ul-Adha (Day 2)', english: 'Eid al-Adha — Day 2', types: ['Religious', 'Public'] },
    { date: '2025-07-06', name: 'Ashura', english: 'Day of Ashura', types: ['Religious', 'Public'] },
    { date: '2025-09-05', name: 'Eid-e-Miladunnabi', english: 'Mawlid al-Nabi', types: ['Religious', 'Public'] },
    { date: '2025-10-02', name: 'Durga Puja (Vijaya Dashami)', english: 'Durga Puja', types: ['Religious', 'Public'] },
    { date: '2025-12-25', name: 'Christmas Day', english: 'Christmas', types: ['Religious', 'Public'] },
  ],
  2026: [
    { date: '2026-01-17', name: 'Shab-e-Barat', english: 'Mid-Sha\'ban', types: ['Religious'] },
    { date: '2026-03-16', name: 'Shab-e-Qadr', english: 'Night of Decree', types: ['Religious'] },
    { date: '2026-03-20', name: 'Eid-ul-Fitr', english: 'Eid al-Fitr', types: ['Religious', 'Public'] },
    { date: '2026-03-21', name: 'Eid-ul-Fitr (Day 2)', english: 'Eid al-Fitr — Day 2', types: ['Religious', 'Public'] },
    { date: '2026-03-22', name: 'Eid-ul-Fitr (Day 3)', english: 'Eid al-Fitr — Day 3', types: ['Religious', 'Public'] },
    { date: '2026-04-14', name: 'Pohela Boishakh', english: 'Bengali New Year', types: ['Cultural', 'Public'] },
    { date: '2026-05-01', name: 'Buddha Purnima', english: 'Vesak', types: ['Religious', 'Public'] },
    { date: '2026-05-27', name: 'Eid-ul-Adha', english: 'Eid al-Adha', types: ['Religious', 'Public'] },
    { date: '2026-05-28', name: 'Eid-ul-Adha (Day 2)', english: 'Eid al-Adha — Day 2', types: ['Religious', 'Public'] },
    { date: '2026-06-26', name: 'Ashura', english: 'Day of Ashura', types: ['Religious', 'Public'] },
    { date: '2026-08-25', name: 'Eid-e-Miladunnabi', english: 'Mawlid al-Nabi', types: ['Religious', 'Public'] },
    { date: '2026-10-21', name: 'Durga Puja (Vijaya Dashami)', english: 'Durga Puja', types: ['Religious', 'Public'] },
    { date: '2026-12-25', name: 'Christmas Day', english: 'Christmas', types: ['Religious', 'Public'] },
  ],
  2027: [
    { date: '2027-01-06', name: 'Shab-e-Barat', english: 'Mid-Sha\'ban', types: ['Religious'] },
    { date: '2027-03-05', name: 'Shab-e-Qadr', english: 'Night of Decree', types: ['Religious'] },
    { date: '2027-03-09', name: 'Eid-ul-Fitr', english: 'Eid al-Fitr', types: ['Religious', 'Public'] },
    { date: '2027-03-10', name: 'Eid-ul-Fitr (Day 2)', english: 'Eid al-Fitr — Day 2', types: ['Religious', 'Public'] },
    { date: '2027-03-11', name: 'Eid-ul-Fitr (Day 3)', english: 'Eid al-Fitr — Day 3', types: ['Religious', 'Public'] },
    { date: '2027-04-14', name: 'Pohela Boishakh', english: 'Bengali New Year', types: ['Cultural', 'Public'] },
    { date: '2027-04-20', name: 'Buddha Purnima', english: 'Vesak', types: ['Religious', 'Public'] },
    { date: '2027-05-16', name: 'Eid-ul-Adha', english: 'Eid al-Adha', types: ['Religious', 'Public'] },
    { date: '2027-05-17', name: 'Eid-ul-Adha (Day 2)', english: 'Eid al-Adha — Day 2', types: ['Religious', 'Public'] },
    { date: '2027-06-15', name: 'Ashura', english: 'Day of Ashura', types: ['Religious', 'Public'] },
    { date: '2027-08-14', name: 'Eid-e-Miladunnabi', english: 'Mawlid al-Nabi', types: ['Religious', 'Public'] },
    { date: '2027-10-09', name: 'Durga Puja (Vijaya Dashami)', english: 'Durga Puja', types: ['Religious', 'Public'] },
    { date: '2027-12-25', name: 'Christmas Day', english: 'Christmas', types: ['Religious', 'Public'] },
  ],
};

// Returns the curated extras for a given (country, year) in the same
// trimmed shape `holidays.service.js → listHolidays()` returns. Empty
// array when the (country, year) isn't catalogued — caller just gets
// whatever Nager returned, unchanged.
export function getExtraHolidays(countryCode, year) {
  const code = String(countryCode || '').toUpperCase();
  const y = Number(year);
  if (code !== 'BD') return [];
  const rows = BD_EXTRA[y];
  if (!rows) return [];
  return rows.map((h) => ({
    date: h.date,
    name: h.name,
    englishName: h.english || h.name,
    countryCode: code,
    fixed: false,
    global: false,
    types: h.types || ['Religious'],
  }));
}
