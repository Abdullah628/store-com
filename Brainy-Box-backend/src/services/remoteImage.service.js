// Fetches an image from a remote URL (a direct link or a Google Drive /
// Dropbox / OneDrive share link) into a Buffer so it can be stored on
// our server. Share links are normalised to their direct-download form.

const MAX_BYTES = 12 * 1024 * 1024; // 12 MB hard cap
const FETCH_TIMEOUT_MS = 20_000;

const ALLOWED_CONTENT_TYPES = [
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/webp',
  'image/gif',
  'image/svg+xml',
  'image/avif',
  // Drive/Dropbox sometimes report a generic type for a real image.
  'application/octet-stream',
  'binary/octet-stream',
];

const EXT_BY_CONTENT_TYPE = {
  'image/png': '.png',
  'image/jpeg': '.jpg',
  'image/jpg': '.jpg',
  'image/webp': '.webp',
  'image/gif': '.gif',
  'image/svg+xml': '.svg',
  'image/avif': '.avif',
};

function extractGoogleDriveId(url) {
  // .../file/d/<ID>/view  |  ?id=<ID>  |  /uc?id=<ID>  |  /open?id=<ID>
  const byPath = url.match(/\/file\/d\/([a-zA-Z0-9_-]+)/);
  if (byPath) return byPath[1];
  const byQuery = url.match(/[?&]id=([a-zA-Z0-9_-]+)/);
  if (byQuery) return byQuery[1];
  return null;
}

/**
 * Turn a share link into something we can fetch directly. Returns the
 * URL to fetch (plus an optional originalName hint). Unknown hosts and
 * plain direct links are returned unchanged.
 */
export function normalizeImageUrl(rawUrl) {
  const url = String(rawUrl || '').trim();
  if (!url) return { fetchUrl: '', name: '' };

  // Google Drive
  if (/drive\.google\.com|docs\.google\.com/i.test(url)) {
    const id = extractGoogleDriveId(url);
    if (id) {
      return {
        fetchUrl: `https://drive.google.com/uc?export=download&id=${id}`,
        name: `gdrive-${id}`,
      };
    }
  }

  // Dropbox — force the direct-download variant.
  if (/dropbox\.com/i.test(url)) {
    let d = url.replace(/([?&])dl=0/i, '$1dl=1');
    if (!/[?&]dl=1/i.test(d)) d += (d.includes('?') ? '&' : '?') + 'dl=1';
    // The raw content host is the most reliable for hot-linking.
    d = d.replace('://www.dropbox.com', '://dl.dropboxusercontent.com');
    return { fetchUrl: d, name: 'dropbox-image' };
  }

  // OneDrive / 1drv.ms — Graph "shares" API resolves public share links
  // to their content without auth: base64url-encode the share URL.
  if (/1drv\.ms|onedrive\.live\.com|sharepoint\.com/i.test(url)) {
    const b64 = Buffer.from(url, 'utf8')
      .toString('base64')
      .replace(/=+$/, '')
      .replace(/\//g, '_')
      .replace(/\+/g, '-');
    return {
      fetchUrl: `https://api.onedrive.com/v1.0/shares/u!${b64}/root/content`,
      name: 'onedrive-image',
    };
  }

  return { fetchUrl: url, name: '' };
}

/**
 * Download a remote image into a Buffer. When `bearerToken` is supplied
 * (e.g. an OAuth token from the Google Drive picker) and `driveFileId`
 * is set, we hit the Drive API directly with the token so private files
 * the user just authorised are reachable.
 *
 * Returns { buffer, name, contentType }. Throws on any validation
 * failure so the caller can surface a clean error message.
 */
export async function fetchRemoteImage(rawUrl, { bearerToken, driveFileId } = {}) {
  let fetchUrl;
  let name;
  const headers = { 'User-Agent': 'BrainyBox-ImageImport/1.0' };

  if (bearerToken && driveFileId) {
    fetchUrl = `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(
      driveFileId,
    )}?alt=media`;
    headers.Authorization = `Bearer ${bearerToken}`;
    name = `gdrive-${driveFileId}`;
  } else {
    const n = normalizeImageUrl(rawUrl);
    fetchUrl = n.fetchUrl;
    name = n.name;
  }

  if (!/^https?:\/\//i.test(fetchUrl)) {
    throw new Error('Please provide a valid http(s) image link.');
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  let resp;
  try {
    resp = await fetch(fetchUrl, {
      redirect: 'follow',
      signal: controller.signal,
      headers,
    });
  } catch (err) {
    clearTimeout(timer);
    if (err.name === 'AbortError') throw new Error('The image took too long to download.');
    throw new Error('Could not reach that link.');
  }
  clearTimeout(timer);

  if (!resp.ok) {
    throw new Error(
      `Could not download the image (HTTP ${resp.status}). Make sure the file is shared as "Anyone with the link".`,
    );
  }

  const contentType = (resp.headers.get('content-type') || '')
    .split(';')[0]
    .trim()
    .toLowerCase();
  if (contentType && !ALLOWED_CONTENT_TYPES.includes(contentType)) {
    // Drive serves an HTML "can't scan for viruses" interstitial for big
    // files — that lands here as text/html.
    throw new Error(
      'That link did not return an image. Share the direct file (public) and try again.',
    );
  }

  const declaredLength = Number(resp.headers.get('content-length') || 0);
  if (declaredLength && declaredLength > MAX_BYTES) {
    throw new Error('Image is too large (max 12 MB).');
  }

  const arrayBuf = await resp.arrayBuffer();
  const buffer = Buffer.from(arrayBuf);
  if (buffer.length === 0) throw new Error('The downloaded image was empty.');
  if (buffer.length > MAX_BYTES) throw new Error('Image is too large (max 12 MB).');

  // Derive a filename + extension. Prefer a real extension from the URL,
  // else from the content-type, else default png.
  let ext = '';
  const fromUrl = fetchUrl.match(/\.(png|jpe?g|webp|gif|svg|avif)(\?|#|$)/i);
  if (fromUrl) ext = `.${fromUrl[1].toLowerCase()}`.replace('.jpeg', '.jpg');
  if (!ext) ext = EXT_BY_CONTENT_TYPE[contentType] || '.png';

  return { buffer, name: `${name || 'image'}${ext}`, contentType };
}
