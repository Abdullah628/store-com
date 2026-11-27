// Minimal RFC-4180 CSV parser. Handles:
//   · Quoted fields with embedded commas and newlines
//   · Escaped double quotes ("" → ")
//   · \r\n or \n line endings
//   · A UTF-8 BOM at the start of the file
//
// Hand-rolled deliberately — we only need to import small operator
// uploads (a few thousand rows max), so the extra ~70KB of a CSV
// library wasn't worth pulling in. Returns the rows as objects keyed
// by the header row (first line).

function parseRows(text) {
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1); // strip BOM
  const rows = [];
  let row = [];
  let cell = '';
  let inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inQuotes) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i += 1; // skip the second quote
        } else {
          inQuotes = false;
        }
      } else {
        cell += c;
      }
      continue;
    }
    if (c === '"') {
      // Quote at start of cell opens a quoted field. Mid-cell quotes
      // are tolerated (Pathao occasionally double-quotes the order id
      // like `"""12876"""` which becomes `"12876"` after one decode
      // pass and we strip the outer quotes downstream).
      inQuotes = true;
      continue;
    }
    if (c === ',') {
      row.push(cell);
      cell = '';
      continue;
    }
    if (c === '\r') {
      // peek-ahead — skip the paired \n on the next iteration
      if (text[i + 1] === '\n') i += 1;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
      continue;
    }
    if (c === '\n') {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
      continue;
    }
    cell += c;
  }
  // Flush the trailing cell / row (file may not end with a newline).
  if (cell.length || row.length) {
    row.push(cell);
    rows.push(row);
  }
  // Drop any completely-empty trailing rows produced by a final newline.
  while (rows.length && rows[rows.length - 1].every((v) => v === '')) {
    rows.pop();
  }
  return rows;
}

// Parse a CSV string into an array of objects, keyed by the header row.
// Header names are kept verbatim (so callers can match either the raw
// Pathao headers like "Order consignment id" or any other source).
export function parseCsv(text) {
  const rows = parseRows(String(text || ''));
  if (rows.length === 0) return { headers: [], rows: [] };
  const headers = rows[0].map((h) => h.trim());
  const out = [];
  for (let i = 1; i < rows.length; i++) {
    const row = rows[i];
    const obj = {};
    for (let j = 0; j < headers.length; j++) {
      obj[headers[j]] = row[j] ?? '';
    }
    out.push(obj);
  }
  return { headers, rows: out };
}
