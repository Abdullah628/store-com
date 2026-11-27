import crypto from 'crypto';

// AES-256-GCM at-rest encryption for tenant credentials. The key comes from
// process.env.SECRETS_KEY (32-byte hex). If the key is missing we fail
// loudly at first use — never silently store plaintext.
const ALGO = 'aes-256-gcm';

function getKey() {
  const hex = process.env.SECRETS_KEY;
  if (!hex) {
    throw new Error(
      'SECRETS_KEY env var is required (64-hex-char string = 32 bytes). Generate one with: node -e "console.log(require(\'crypto\').randomBytes(32).toString(\'hex\'))"',
    );
  }
  const buf = Buffer.from(hex, 'hex');
  if (buf.length !== 32) {
    throw new Error(`SECRETS_KEY must decode to 32 bytes (got ${buf.length})`);
  }
  return buf;
}

export function encryptSecret(plaintext) {
  if (plaintext == null || plaintext === '') return '';
  const key = getKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv(ALGO, key, iv);
  const encrypted = Buffer.concat([
    cipher.update(String(plaintext), 'utf8'),
    cipher.final(),
  ]);
  const tag = cipher.getAuthTag();
  // Format: v1:<iv>:<tag>:<ciphertext> (base64). Versioned for future rotation.
  return [
    'v1',
    iv.toString('base64'),
    tag.toString('base64'),
    encrypted.toString('base64'),
  ].join(':');
}

export function decryptSecret(payload) {
  if (!payload) return '';
  const parts = String(payload).split(':');
  if (parts.length !== 4 || parts[0] !== 'v1') {
    throw new Error('Encrypted payload format invalid');
  }
  const [, ivB64, tagB64, ctB64] = parts;
  const key = getKey();
  const iv = Buffer.from(ivB64, 'base64');
  const tag = Buffer.from(tagB64, 'base64');
  const ct = Buffer.from(ctB64, 'base64');
  const decipher = crypto.createDecipheriv(ALGO, key, iv);
  decipher.setAuthTag(tag);
  const decrypted = Buffer.concat([decipher.update(ct), decipher.final()]);
  return decrypted.toString('utf8');
}

// One-way hash for verifying a bearer-style API key (e.g. the per-company
// agent key) without ever storing the plaintext. Unlike encryptSecret/
// decryptSecret above, this is deliberately NOT reversible — the key is only
// ever shown once, at generation time; after that we only need to confirm a
// presented key matches, never read it back. A fast, unsalted SHA-256 is
// appropriate here (unlike a user password) because the input is already a
// high-entropy random token, not something guessable to brute-force.
export function hashApiKey(key) {
  return crypto.createHash('sha256').update(String(key || ''), 'utf8').digest('hex');
}
