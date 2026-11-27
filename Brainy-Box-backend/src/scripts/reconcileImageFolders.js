// Reconcile per-company image folders to the _id-based layout.
//
// Image folders are now keyed by the company's IMMUTABLE Mongo _id, not its
// slug/name (which can change and orphan the folder). Layout:
//   uploads/<companyId>/{products,categories,pages,pathao}/
//
// This script migrates an existing install to that layout and fixes drift:
//
//   1. MIGRATE (default): for every company, if a folder exists under its
//      current slug (or a provided --map old=slug) but NOT yet under its
//      _id, move/merge it to uploads/<_id>/. Idempotent.
//
//   2. --consolidate [--into <companyId|slug>]: merge EVERY company-like
//      image folder into ONE company's _id folder. For single-company
//      installs whose images got scattered across differently-named folders.
//
// Usage:
//   node src/scripts/reconcileImageFolders.js                 # dry-run migrate
//   node src/scripts/reconcileImageFolders.js --apply         # migrate slug→_id
//   node src/scripts/reconcileImageFolders.js --apply --map shop=<slug>
//   node src/scripts/reconcileImageFolders.js --apply --consolidate
//   node src/scripts/reconcileImageFolders.js --apply --consolidate --into <id|slug>
//
// Safe: never overwrites a file that already exists at the destination
// (image filenames are content-deterministic, so a same-named file is the
// same image). Dry-run by default.

import fs from 'fs';
import path from 'path';
import 'dotenv/config';
import { connectMongo } from '../config/mongo.js';
import { Company } from '../models/company.model.js';
import { PageContent } from '../models/pageContent.model.js';
import {
  storageRoot,
  ensureStorageFolder,
  companyDir,
} from '../services/mirror/imageMirror.service.js';
import { logger } from '../utils/logger.js';

// Folders at the storage root that are NOT per-company image folders.
const RESERVED = new Set([
  'branding',
  'capital-entries',
  'purchase-orders',
  '.gitignore',
]);

function sanitize(v) {
  return String(v || '')
    .toLowerCase()
    .replace(/[^a-z0-9-]/g, '-');
}

// A folder "looks like" a company image folder if it holds any per-company
// subfolder. Distinguishes a real image folder from something unrelated.
function looksLikeCompanyFolder(absDir) {
  try {
    const entries = fs.readdirSync(absDir);
    return ['products', 'categories', 'pages', 'pathao'].some((s) =>
      entries.includes(s),
    );
  } catch {
    return false;
  }
}

function countFiles(absDir) {
  let n = 0;
  const walk = (d) => {
    let items;
    try {
      items = fs.readdirSync(d, { withFileTypes: true });
    } catch {
      return;
    }
    for (const it of items) {
      if (it.isDirectory()) walk(path.join(d, it.name));
      else n++;
    }
  };
  walk(absDir);
  return n;
}

// Recursively merge srcDir into destDir. Existing dest files are left in
// place (never overwritten). Returns { moved, skipped }.
function mergeDir(srcDir, destDir, apply) {
  let moved = 0;
  let skipped = 0;
  const walk = (from, to) => {
    let items;
    try {
      items = fs.readdirSync(from, { withFileTypes: true });
    } catch {
      return;
    }
    if (apply) fs.mkdirSync(to, { recursive: true });
    for (const it of items) {
      const s = path.join(from, it.name);
      const d = path.join(to, it.name);
      if (it.isDirectory()) walk(s, d);
      else if (fs.existsSync(d)) skipped++;
      else {
        moved++;
        if (apply) fs.renameSync(s, d);
      }
    }
  };
  walk(srcDir, destDir);
  return { moved, skipped };
}

// Rewrite stored page-image URLs in a company's PageContent docs so they
// point at the NEW folder key. Page images are saved as
//   /api/uploads/<folder>/pages/<file>
// and stored verbatim inside `sections`/`sectionsBn`. After a folder move the
// <folder> segment is stale, so every image on the page 404s. We deep string-
// replace the folder segment for exactly the /pages/ path (leaving branding
// and any external URLs untouched). `fromKeys` are the OLD folder names to
// replace; `toKey` is the company _id.
//
// Returns the number of docs updated.
async function rewritePageImageUrls(companyId, fromKeys, toKey, apply) {
  if (!fromKeys.length) return 0;
  const docs = await PageContent.find({ companyId }).lean();
  let changed = 0;
  for (const doc of docs) {
    let json = JSON.stringify({ sections: doc.sections || {}, sectionsBn: doc.sectionsBn || {} });
    let touched = false;
    for (const from of fromKeys) {
      if (from === toKey) continue;
      const needle = `/api/uploads/${from}/pages/`;
      if (json.includes(needle)) {
        json = json.split(needle).join(`/api/uploads/${toKey}/pages/`);
        touched = true;
      }
    }
    if (!touched) continue;
    changed++;
    if (apply) {
      const parsed = JSON.parse(json);
      await PageContent.updateOne(
        { _id: doc._id },
        { $set: { sections: parsed.sections, sectionsBn: parsed.sectionsBn } },
      );
    }
  }
  return changed;
}

// Move srcName folder → destDir, removing the emptied source after.
function relocate(root, srcName, destDir, apply) {
  const srcAbs = path.join(root, srcName);
  const { moved, skipped } = mergeDir(srcAbs, destDir, apply);
  if (apply && countFiles(srcAbs) === 0) {
    try {
      fs.rmSync(srcAbs, { recursive: true, force: true });
    } catch (err) {
      logger.warn(`could not remove empty ${srcName}: ${err.message}`);
    }
  }
  return { moved, skipped };
}

async function main() {
  const args = process.argv.slice(2);
  const apply = args.includes('--apply');
  const consolidate = args.includes('--consolidate');
  const intoIdx = args.indexOf('--into');
  const intoArg = intoIdx !== -1 && args[intoIdx + 1] ? args[intoIdx + 1] : null;
  // Explicit source→company hints for migrate: --map <folderName>=<slug|id>.
  const explicitMap = new Map();
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--map' && args[i + 1]) {
      const [from, to] = args[i + 1].split('=');
      if (from && to) explicitMap.set(sanitize(from), to);
    }
  }

  await connectMongo();
  const root = storageRoot();
  fs.mkdirSync(root, { recursive: true });

  const companies = await Company.find({}).select('slug name').lean();
  const byId = new Map(companies.map((c) => [String(c._id), c]));
  const bySlug = new Map(companies.map((c) => [sanitize(c.slug), c]));
  const idSet = new Set(companies.map((c) => String(c._id)));

  console.log(`\nStorage root: ${root}`);
  console.log(
    `Companies:\n${companies
      .map((c) => `  ${c.name}  slug="${c.slug}"  _id=${c._id}`)
      .join('\n')}`,
  );
  console.log(apply ? '\nMODE: APPLY\n' : '\nMODE: DRY-RUN (pass --apply to perform)\n');

  const dirsOnDisk = () =>
    fs
      .readdirSync(root, { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .map((d) => d.name);

  // ── CONSOLIDATE ─────────────────────────────────────────────────────────
  if (consolidate) {
    // Resolve destination company → its _id folder.
    let destCompany = null;
    if (intoArg) {
      destCompany = byId.get(intoArg) || bySlug.get(sanitize(intoArg)) || null;
    } else if (companies.length === 1) {
      destCompany = companies[0];
    }
    if (!destCompany) {
      console.log(
        `Cannot pick a consolidation target automatically. Re-run with ` +
          `--into <companyId|slug> (companies above).\n`,
      );
      process.exit(1);
    }
    const destId = String(destCompany._id);
    const destDir = companyDir(destId);
    console.log(`Consolidating ALL company image folders → uploads/${destId}/  (${destCompany.name})\n`);
    if (apply) ensureStorageFolder(destId);

    const sources = dirsOnDisk().filter(
      (name) =>
        !RESERVED.has(name) &&
        name !== destId &&
        looksLikeCompanyFolder(path.join(root, name)),
    );
    if (sources.length === 0) console.log('Nothing to consolidate. ✅\n');
    for (const src of sources) {
      const { moved, skipped } = relocate(root, src, destDir, apply);
      console.log(
        `  uploads/${src}/ → uploads/${destId}/  (${moved} moved, ${skipped} already present)${
          apply ? ' ✓' : ''
        }`,
      );
    }
    // Rewrite stored page-image URLs for the destination company: any old
    // folder name (the merged sources + its own slug) → the _id.
    const fromKeys = [
      ...new Set([...sources, sanitize(destCompany.slug)].filter((k) => k && k !== destId)),
    ];
    const rn = await rewritePageImageUrls(destId, fromKeys, destId, apply);
    if (rn > 0) {
      console.log(
        `  ↻ ${apply ? 'rewrote' : 'would rewrite'} page-image URLs in ${rn} page(s)`,
      );
    }
    console.log(
      apply
        ? `\nDone. All images under uploads/${destId}/. Verify:\n  curl -I http://localhost:4000/api/uploads/${destId}/products/<id>/<img>\n`
        : '\nDry-run complete. Re-run with --apply --consolidate.\n',
    );
    process.exit(0);
  }

  // ── MIGRATE slug → _id ────────────────────────────────────────────────────
  // For each company: if its folder isn't yet under <_id> but exists under
  // its slug (or a --map hint), move it there.
  let did = 0;
  // Folder names the migrate step handled (so orphan/missing reporting below
  // doesn't double-flag them) and target ids it created/planned.
  const claimedSources = new Set();
  const claimedTargets = new Set();
  for (const c of companies) {
    const id = String(c._id);
    const idDir = companyDir(id);
    const slug = sanitize(c.slug);

    // Candidate source folder names for THIS company: its slug + any --map
    // hint whose target resolves to this company.
    const candidates = new Set();
    if (slug && slug !== id) candidates.add(slug);
    for (const [from, to] of explicitMap) {
      const target = byId.get(to) || bySlug.get(sanitize(to));
      if (target && String(target._id) === id) candidates.add(from);
    }

    const movedFrom = [];
    for (const cand of candidates) {
      const candAbs = path.join(root, cand);
      if (!fs.existsSync(candAbs) || !looksLikeCompanyFolder(candAbs)) continue;
      const files = countFiles(candAbs);
      console.log(
        `[migrate] ${c.name}: uploads/${cand}/ → uploads/${id}/  (${files} files)`,
      );
      if (apply) {
        ensureStorageFolder(id);
        const { moved, skipped } = relocate(root, cand, idDir, true);
        console.log(`  ✓ ${moved} moved, ${skipped} already present`);
      }
      movedFrom.push(cand);
      claimedSources.add(cand);
      claimedTargets.add(id);
      did++;
    }

    // Rewrite any stored page-image URLs that referenced the old folder
    // name(s) so they resolve under the new _id folder. Also cover the slug
    // itself even if no folder move happened (URLs may pre-date the folder).
    const rewriteFrom = [...new Set([...movedFrom, slug].filter((k) => k && k !== id))];
    if (rewriteFrom.length) {
      const n = await rewritePageImageUrls(c._id, rewriteFrom, id, apply);
      if (n > 0) {
        console.log(
          `  ↻ ${apply ? 'rewrote' : 'would rewrite'} page-image URLs in ${n} page(s) (${rewriteFrom.join(', ')} → ${id})`,
        );
      }
    }
  }

  // Report leftover orphan folders that couldn't be mapped to a company —
  // EXCLUDING any the migrate step already claimed (its slug folder). In a
  // dry-run the folder hasn't physically moved yet, so without this exclusion
  // a to-be-migrated slug folder would be double-reported as an orphan.
  const orphans = dirsOnDisk().filter(
    (name) =>
      !RESERVED.has(name) &&
      !idSet.has(name) &&
      !claimedSources.has(name) &&
      looksLikeCompanyFolder(path.join(root, name)),
  );
  for (const o of orphans) {
    console.log(
      `[orphan]  uploads/${o}/ (${countFiles(
        path.join(root, o),
      )} files) — not matched to any company. ` +
        `Use --map ${o}=<companyId|slug> to migrate, or --consolidate for a single-company install.`,
    );
  }

  // Ensure every company has its _id folder tree (created empty if new).
  // Skip companies the migrate step is handling (their _id folder is created
  // by the move, or would be on --apply) so we don't print a confusing
  // "missing" for a folder that's about to be filled.
  for (const c of companies) {
    const id = String(c._id);
    if (claimedTargets.has(id)) continue;
    if (!fs.existsSync(companyDir(id))) {
      console.log(
        `[missing]  ${c.name}: no uploads/${id}/ yet (empty — will fill on next image sync)`,
      );
      if (apply) ensureStorageFolder(id);
    }
  }

  if (did === 0 && orphans.length === 0) {
    console.log('\nEverything already on the _id layout. ✅');
  }
  console.log(
    apply
      ? '\nDone. Verify: curl -I http://localhost:4000/api/uploads/<companyId>/products/<id>/<img>\n'
      : '\nDry-run complete. Re-run with --apply.\n',
  );
  process.exit(0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
