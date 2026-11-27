// Cloud-drive file pickers for the page-image field. Each picker is
// gated on a provider credential (a Vite env var). When the credential
// is absent the corresponding button stays hidden, so the feature
// degrades gracefully until the operator configures it.
//
// Required env (set in frontend/.env, then rebuild):
//   VITE_GOOGLE_API_KEY     — Google Cloud API key (Picker API enabled)
//   VITE_GOOGLE_CLIENT_ID   — OAuth 2.0 Web client ID (Drive scope)
//   VITE_DROPBOX_APP_KEY    — Dropbox app key (Chooser/drop-ins)

export const GOOGLE_API_KEY = import.meta.env.VITE_GOOGLE_API_KEY || '';
export const GOOGLE_CLIENT_ID = import.meta.env.VITE_GOOGLE_CLIENT_ID || '';
export const DROPBOX_APP_KEY = import.meta.env.VITE_DROPBOX_APP_KEY || '';

export const googleDriveConfigured = Boolean(GOOGLE_API_KEY && GOOGLE_CLIENT_ID);
export const dropboxConfigured = Boolean(DROPBOX_APP_KEY);

const GOOGLE_SCOPE = 'https://www.googleapis.com/auth/drive.readonly';

// Inject a <script> once and resolve when it has loaded.
const loaded = {};
function loadScript(src, attrs = {}) {
  if (loaded[src]) return loaded[src];
  loaded[src] = new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = src;
    s.async = true;
    s.defer = true;
    Object.entries(attrs).forEach(([k, v]) => s.setAttribute(k, v));
    s.onload = () => resolve();
    s.onerror = () => {
      delete loaded[src];
      reject(new Error(`Failed to load ${src}`));
    };
    document.head.appendChild(s);
  });
  return loaded[src];
}

/* ------------------------------ Google Drive ----------------------------- */

let tokenClient = null;

async function ensureGoogle() {
  await loadScript('https://apis.google.com/js/api.js');
  await loadScript('https://accounts.google.com/gsi/client');
  // Load the picker module.
  await new Promise((resolve) => window.gapi.load('picker', resolve));
}

function getGoogleAccessToken() {
  return new Promise((resolve, reject) => {
    if (!tokenClient) {
      tokenClient = window.google.accounts.oauth2.initTokenClient({
        client_id: GOOGLE_CLIENT_ID,
        scope: GOOGLE_SCOPE,
        callback: () => {}, // set per-request below
      });
    }
    tokenClient.callback = (resp) => {
      if (resp.error) return reject(new Error(resp.error));
      resolve(resp.access_token);
    };
    tokenClient.requestAccessToken({ prompt: '' });
  });
}

/**
 * Opens the Google Drive picker (images only). Resolves with
 * { id, name, url, token } for the chosen file, or null if cancelled.
 * `token` lets the backend fetch private files the user just authorised.
 */
export async function openGoogleDrivePicker() {
  if (!googleDriveConfigured) {
    throw new Error('Google Drive is not configured.');
  }
  await ensureGoogle();
  const token = await getGoogleAccessToken();

  return new Promise((resolve, reject) => {
    try {
      const view = new window.google.picker.View(
        window.google.picker.ViewId.DOCS_IMAGES,
      );
      const picker = new window.google.picker.PickerBuilder()
        .addView(view)
        .setOAuthToken(token)
        .setDeveloperKey(GOOGLE_API_KEY)
        .setCallback((data) => {
          const action = data[window.google.picker.Response.ACTION];
          if (action === window.google.picker.Action.PICKED) {
            const doc = data[window.google.picker.Response.DOCUMENTS][0];
            resolve({
              id: doc[window.google.picker.Document.ID],
              name: doc[window.google.picker.Document.NAME],
              url: doc[window.google.picker.Document.URL],
              token,
            });
          } else if (action === window.google.picker.Action.CANCEL) {
            resolve(null);
          }
        })
        .build();
      picker.setVisible(true);
    } catch (err) {
      reject(err);
    }
  });
}

/* -------------------------------- Dropbox -------------------------------- */

async function ensureDropbox() {
  await loadScript('https://www.dropbox.com/static/api/2/dropins.js', {
    id: 'dropboxjs',
    'data-app-key': DROPBOX_APP_KEY,
  });
}

/**
 * Opens the Dropbox chooser (images only, direct link). Resolves with
 * { name, url } for the chosen file, or null if cancelled.
 */
export async function openDropboxChooser() {
  if (!dropboxConfigured) {
    throw new Error('Dropbox is not configured.');
  }
  await ensureDropbox();
  return new Promise((resolve, reject) => {
    if (!window.Dropbox) {
      reject(new Error('Dropbox chooser failed to load.'));
      return;
    }
    window.Dropbox.choose({
      linkType: 'direct',
      multiselect: false,
      extensions: ['images'],
      success: (files) => {
        const f = files && files[0];
        resolve(f ? { name: f.name, url: f.link } : null);
      },
      cancel: () => resolve(null),
    });
  });
}
