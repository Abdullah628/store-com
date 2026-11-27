#!/usr/bin/env node
/**
 * Download / refresh the GeoLite2-City binary that drives offline IP
 * geo lookups in `services/geo.service.js`.
 *
 * Usage:
 *   GEOIP_LICENSE_KEY=xxxx npm run geo:refresh
 *
 * The license key is free — sign up at
 *   https://www.maxmind.com/en/geolite2/signup
 * and grab one from the "Manage License Keys" section. The script
 * downloads the latest .mmdb (compressed tar.gz), extracts it to
 * `geo/GeoLite2-City.mmdb`, and exits. Designed to run weekly via
 * a cron / CI job so the city lookups stay current.
 */
import fs from 'fs';
import https from 'https';
import path from 'path';
import zlib from 'zlib';
import tar from 'tar-stream';

const LICENSE = process.env.GEOIP_LICENSE_KEY;
if (!LICENSE) {
  console.error(
    '[geo:refresh] Missing GEOIP_LICENSE_KEY. Sign up at https://www.maxmind.com/en/geolite2/signup',
  );
  process.exit(1);
}

const URL = `https://download.maxmind.com/app/geoip_download?edition_id=GeoLite2-City&license_key=${LICENSE}&suffix=tar.gz`;
const DEST_DIR = path.join(process.cwd(), 'geo');
const DEST_FILE = path.join(DEST_DIR, 'GeoLite2-City.mmdb');

if (!fs.existsSync(DEST_DIR)) {
  fs.mkdirSync(DEST_DIR, { recursive: true });
}

console.log(`[geo:refresh] downloading from MaxMind…`);

https
  .get(URL, (res) => {
    if (res.statusCode === 302 || res.statusCode === 301) {
      // Maxmind redirects to the actual CDN — follow once.
      https.get(res.headers.location, handle);
      return;
    }
    handle(res);
  })
  .on('error', (err) => {
    console.error(`[geo:refresh] download failed: ${err.message}`);
    process.exit(1);
  });

function handle(res) {
  if (res.statusCode !== 200) {
    console.error(`[geo:refresh] HTTP ${res.statusCode}`);
    process.exit(1);
  }
  const gunzip = zlib.createGunzip();
  const extract = tar.extract();
  let written = false;
  extract.on('entry', (header, stream, next) => {
    if (header.name.endsWith('.mmdb')) {
      const tmp = `${DEST_FILE}.tmp`;
      const out = fs.createWriteStream(tmp);
      stream.pipe(out);
      stream.on('end', () => {
        fs.renameSync(tmp, DEST_FILE);
        written = true;
        console.log(`[geo:refresh] wrote ${DEST_FILE}`);
        next();
      });
    } else {
      stream.resume();
      stream.on('end', next);
    }
  });
  extract.on('finish', () => {
    if (!written) {
      console.error('[geo:refresh] no .mmdb found in archive');
      process.exit(1);
    }
  });
  res.pipe(gunzip).pipe(extract);
}
