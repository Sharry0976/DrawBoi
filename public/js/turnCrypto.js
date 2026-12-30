/**
 * Passphrase-locked AES-256-GCM encryption/decryption for static TURN config
 * using the browser's built-in Web Crypto API (zero dependencies).
 *
 * Format matches Who's the Spy so `public/turnConfig.enc.json` is safe to commit
 * to GitHub: without the passphrase, the TURN credentials cannot be read.
 */

const DEFAULT_ITERATIONS = 250000;
const ENCRYPTED_TURN_FILE = '/turnConfig.enc.json';

function bytesToBase64(bytes) {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function base64ToBytes(b64) {
  const binary = atob(String(b64 || ''));
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

function requireWebCrypto() {
  if (!globalThis.crypto?.subtle) {
    throw new Error('Web Crypto API requires HTTPS or localhost.');
  }
  return globalThis.crypto.subtle;
}

async function deriveAesKey(passphrase, saltBytes, iterations, usages) {
  const subtle = requireWebCrypto();
  const encoder = new TextEncoder();
  const keyMaterial = await subtle.importKey(
    'raw',
    encoder.encode(String(passphrase)),
    'PBKDF2',
    false,
    ['deriveKey'],
  );
  return subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: saltBytes,
      iterations,
      hash: 'SHA-256',
    },
    keyMaterial,
    { name: 'AES-GCM', length: 256 },
    false,
    usages,
  );
}

export function normalizeTurnUrls(rawUrls) {
  const list = Array.isArray(rawUrls)
    ? rawUrls
    : String(rawUrls || '').split(',');
  return list
    .map((s) => String(s || '').trim())
    .filter(Boolean)
    .map((u) => (/^(stun|turn|turns):/i.test(u) ? u : `turn:${u}`));
}

/**
 * Encrypts a TURN config object `{ urls, username, credential }` with a passphrase.
 */
export async function encryptTurnConfig(config, passphrase, iterations = DEFAULT_ITERATIONS) {
  const subtle = requireWebCrypto();
  if (!passphrase || String(passphrase).length < 4) {
    throw new Error('Choose a passphrase of at least 4 characters.');
  }
  const urls = normalizeTurnUrls(config?.urls);
  if (urls.length === 0) {
    throw new Error('At least one TURN URL is required.');
  }

  const normalizedConfig = {
    urls,
    username: String(config.username || '').trim(),
    credential: String(config.credential || '').trim(),
  };

  const salt = new Uint8Array(16);
  const iv = new Uint8Array(12);
  globalThis.crypto.getRandomValues(salt);
  globalThis.crypto.getRandomValues(iv);

  const key = await deriveAesKey(passphrase, salt, iterations, ['encrypt']);
  const plaintext = new TextEncoder().encode(JSON.stringify(normalizedConfig));
  const encrypted = await subtle.encrypt({ name: 'AES-GCM', iv }, key, plaintext);

  return {
    version: 1,
    kdf: 'PBKDF2-SHA256',
    iterations,
    salt: bytesToBase64(salt),
    iv: bytesToBase64(iv),
    ciphertext: bytesToBase64(new Uint8Array(encrypted)),
  };
}

/**
 * Decrypts a JSON payload produced by `encryptTurnConfig`.
 */
export async function decryptTurnConfig(payload, passphrase) {
  const subtle = requireWebCrypto();
  if (!passphrase) {
    throw new Error('Enter the relay passphrase first.');
  }
  if (!payload?.salt || !payload?.iv || !payload?.ciphertext) {
    throw new Error('Encrypted relay file is missing required fields.');
  }

  const salt = base64ToBytes(payload.salt);
  const iv = base64ToBytes(payload.iv);
  const ciphertext = base64ToBytes(payload.ciphertext);
  const iterations = Number(payload.iterations) || DEFAULT_ITERATIONS;

  const key = await deriveAesKey(passphrase, salt, iterations, ['decrypt']);

  let decrypted;
  try {
    decrypted = await subtle.decrypt({ name: 'AES-GCM', iv }, key, ciphertext);
  } catch {
    throw new Error('Wrong passphrase (or corrupted encrypted relay file).');
  }

  const text = new TextDecoder().decode(decrypted);
  const parsed = JSON.parse(text);
  const urls = normalizeTurnUrls(parsed?.urls);
  if (urls.length === 0) {
    throw new Error('Decrypted relay config is invalid.');
  }
  return {
    urls,
    username: String(parsed.username || ''),
    credential: String(parsed.credential || ''),
  };
}

/**
 * Fetches `/turnConfig.enc.json` from the site origin.
 */
export async function fetchEncryptedTurnBlob(url = ENCRYPTED_TURN_FILE) {
  const res = await fetch(url, { cache: 'no-store' });
  if (res.status === 404) {
    throw new Error(
      'Encrypted relay file (public/turnConfig.enc.json) not found yet. Generate it with tools/encrypt-turn.html.',
    );
  }
  if (!res.ok) {
    throw new Error(`Could not load encrypted relay file (HTTP ${res.status}).`);
  }
  return res.json();
}
