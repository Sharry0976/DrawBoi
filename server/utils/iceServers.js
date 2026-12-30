'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const DEFAULT_STUN_SERVERS = [
  { urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] },
];

const DEFAULT_ENCRYPTED_TURN_PATH = path.join(__dirname, '..', '..', 'public', 'turnConfig.enc.json');
const DEFAULT_ITERATIONS = 250_000;

function parseList(raw) {
  if (typeof raw !== 'string') return [];
  return raw
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

/**
 * Ensures TURN URLs always include a scheme (adds `turn:` if user pasted bare `host:port`).
 */
function normalizeTurnUrls(rawUrls) {
  const list = Array.isArray(rawUrls) ? rawUrls : parseList(String(rawUrls || ''));
  return list
    .map((s) => String(s || '').trim())
    .filter(Boolean)
    .map((u) => (/^(stun|turn|turns):/i.test(u) ? u : `turn:${u}`));
}

function hasTurnServer(iceServers) {
  if (!Array.isArray(iceServers)) return false;
  return iceServers.some((entry) => {
    const urls = Array.isArray(entry?.urls) ? entry.urls : [entry?.urls];
    return urls.some((u) => typeof u === 'string' && /^turns?:/i.test(u.trim()));
  });
}

function buildStaticIceServers(env = process.env) {
  const stunUrls = parseList(env.STUN_URLS);
  const servers = stunUrls.length > 0
    ? [{ urls: stunUrls }]
    : [...DEFAULT_STUN_SERVERS];

  const turnUrls = normalizeTurnUrls(env.TURN_URLS);
  if (turnUrls.length > 0) {
    const turnEntry = { urls: turnUrls };
    if (env.TURN_USERNAME) turnEntry.username = String(env.TURN_USERNAME);
    if (env.TURN_CREDENTIAL) turnEntry.credential = String(env.TURN_CREDENTIAL);
    servers.push(turnEntry);
  }

  return servers;
}

/**
 * Node-side decryption matching Web Crypto PBKDF2-SHA256 + AES-256-GCM
 * produced by `public/js/turnCrypto.js` / `tools/encrypt-turn.html`.
 */
function decryptTurnPayloadNode(payload, passphrase) {
  if (!passphrase) {
    throw new Error('TURN passphrase is required.');
  }
  if (!payload?.salt || !payload?.iv || !payload?.ciphertext) {
    throw new Error('Encrypted TURN file is missing required fields.');
  }

  const salt = Buffer.from(payload.salt, 'base64');
  const iv = Buffer.from(payload.iv, 'base64');
  const combined = Buffer.from(payload.ciphertext, 'base64');
  if (combined.length <= 16) {
    throw new Error('Encrypted TURN ciphertext is invalid.');
  }

  // Web Crypto AES-GCM appends the 16-byte auth tag to the end of ciphertext.
  const tag = combined.subarray(combined.length - 16);
  const encrypted = combined.subarray(0, combined.length - 16);
  const iterations = Number(payload.iterations) || DEFAULT_ITERATIONS;

  const key = crypto.pbkdf2Sync(String(passphrase), salt, iterations, 32, 'sha256');
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(tag);

  let decrypted;
  try {
    decrypted = Buffer.concat([decipher.update(encrypted), decipher.final()]).toString('utf8');
  } catch {
    throw new Error('Wrong TURN_PASSPHRASE (or corrupted turnConfig.enc.json).');
  }

  const parsed = JSON.parse(decrypted);
  const urls = normalizeTurnUrls(parsed?.urls);
  if (urls.length === 0) {
    throw new Error('Decrypted TURN config has no valid URLs.');
  }

  return {
    urls,
    username: String(parsed.username || ''),
    credential: String(parsed.credential || ''),
  };
}

function loadEncryptedTurnFromFile(encryptedTurnPath, passphrase) {
  if (!encryptedTurnPath || !fs.existsSync(encryptedTurnPath)) return null;
  const raw = fs.readFileSync(encryptedTurnPath, 'utf8');
  const payload = JSON.parse(raw);
  const decoded = decryptTurnPayloadNode(payload, passphrase);
  return [
    ...DEFAULT_STUN_SERVERS,
    {
      urls: decoded.urls,
      ...(decoded.username ? { username: decoded.username } : {}),
      ...(decoded.credential ? { credential: decoded.credential } : {}),
    },
  ];
}

/**
 * Fetches dynamic ICE servers from Metered.ca TURN API (optional).
 */
async function fetchMeteredIceServers(env, fetchImpl) {
  const domain = String(env.METERED_DOMAIN || '').trim().replace(/^https?:\/\//i, '').replace(/\/+$/, '');
  const apiKey = String(env.METERED_API_KEY || '').trim();
  if (!domain || !apiKey) return null;

  const url = `https://${domain}/api/v1/turn/credentials?apiKey=${encodeURIComponent(apiKey)}`;
  const res = await fetchImpl(url, { signal: AbortSignal.timeout(5000) });
  if (!res.ok) {
    throw new Error(`Metered TURN API returned HTTP ${res.status}`);
  }
  const data = await res.json();
  if (!Array.isArray(data) || data.length === 0) {
    throw new Error('Metered TURN API returned empty ICE server list');
  }
  return data;
}

/**
 * Generates short-lived TURN credentials via Cloudflare Calls/Realtime TURN API (optional).
 */
async function fetchCloudflareIceServers(env, fetchImpl) {
  const keyId = String(env.CLOUDFLARE_TURN_KEY_ID || '').trim();
  const apiToken = String(env.CLOUDFLARE_TURN_API_TOKEN || '').trim();
  if (!keyId || !apiToken) return null;

  const ttlSeconds = Math.min(86_400, Math.max(60, Number(env.CLOUDFLARE_TURN_TTL) || 3600));
  const url = `https://rtc.live.cloudflare.com/v1/turn/keys/${encodeURIComponent(keyId)}/credentials/generate-ice-servers`;
  const res = await fetchImpl(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ ttl: ttlSeconds }),
    signal: AbortSignal.timeout(5000),
  });
  if (!res.ok) {
    throw new Error(`Cloudflare TURN API returned HTTP ${res.status}`);
  }
  const data = await res.json();
  const list = Array.isArray(data?.iceServers)
    ? data.iceServers
    : (data?.iceServers ? [data.iceServers] : []);
  if (list.length === 0) {
    throw new Error('Cloudflare TURN API returned empty ICE server list');
  }
  return list;
}

/**
 * Creates a cached ICE server provider supporting:
 * 1. Cloudflare Calls/Realtime TURN (CLOUDFLARE_TURN_KEY_ID + CLOUDFLARE_TURN_API_TOKEN)
 * 2. Metered.ca dynamic TURN (METERED_DOMAIN + METERED_API_KEY)
 * 3. Encrypted `public/turnConfig.enc.json` decrypted via `TURN_PASSPHRASE` env var
 * 4. Static TURN/STUN env vars (TURN_URLS + TURN_USERNAME + TURN_CREDENTIAL, STUN_URLS)
 * 5. Default Google STUN fallback
 */
function createIceServerProvider({
  env = process.env,
  fetchImpl = globalThis.fetch,
  cacheTtlMs = 5 * 60_000,
  encryptedTurnPath = DEFAULT_ENCRYPTED_TURN_PATH,
} = {}) {
  let cache = null;
  let cacheExpiresAt = 0;

  async function getIceConfig() {
    const now = Date.now();
    if (cache && now < cacheExpiresAt) {
      return cache;
    }

    const encryptedTurnAvailable = Boolean(encryptedTurnPath && fs.existsSync(encryptedTurnPath));
    const iceTransportPolicy = String(env.FORCE_TURN_RELAY || '').toLowerCase() === 'true'
      ? 'relay'
      : 'all';

    let iceServers = null;
    let provider = 'stun-default';

    // Priority 1: Cloudflare ephemeral TURN credentials
    if (env.CLOUDFLARE_TURN_KEY_ID && env.CLOUDFLARE_TURN_API_TOKEN && typeof fetchImpl === 'function') {
      try {
        iceServers = await fetchCloudflareIceServers(env, fetchImpl);
        if (iceServers) provider = 'cloudflare';
      } catch (err) {
        console.warn(`[voice] Cloudflare TURN lookup failed, falling back: ${err.message}`);
      }
    }

    // Priority 2: Metered dynamic TURN credentials
    if (!iceServers && env.METERED_DOMAIN && env.METERED_API_KEY && typeof fetchImpl === 'function') {
      try {
        iceServers = await fetchMeteredIceServers(env, fetchImpl);
        if (iceServers) provider = 'metered';
      } catch (err) {
        console.warn(`[voice] Metered TURN lookup failed, falling back: ${err.message}`);
      }
    }

    // Priority 3: Encrypted turnConfig.enc.json with server TURN_PASSPHRASE
    if (!iceServers && encryptedTurnAvailable && env.TURN_PASSPHRASE) {
      try {
        iceServers = loadEncryptedTurnFromFile(encryptedTurnPath, env.TURN_PASSPHRASE);
        if (iceServers) provider = 'encrypted-server';
      } catch (err) {
        console.warn(`[voice] Encrypted TURN decryption failed, falling back: ${err.message}`);
      }
    }

    // Priority 4: Static TURN/STUN env vars (or default Google STUN)
    if (!iceServers) {
      iceServers = buildStaticIceServers(env);
      provider = hasTurnServer(iceServers) ? 'static-turn' : 'stun-default';
    }

    const config = {
      iceServers,
      iceTransportPolicy: hasTurnServer(iceServers) ? iceTransportPolicy : 'all',
      turnConfigured: hasTurnServer(iceServers),
      encryptedTurnAvailable,
      provider,
    };

    cache = config;
    const ttl = (provider === 'stun-default' && (env.CLOUDFLARE_TURN_KEY_ID || env.METERED_API_KEY || env.TURN_PASSPHRASE))
      ? 30_000
      : cacheTtlMs;
    cacheExpiresAt = now + ttl;

    return config;
  }

  getIceConfig.getCachedStatus = () => {
    if (!cache || Date.now() >= cacheExpiresAt) return null;
    return {
      turnConfigured: Boolean(cache.turnConfigured),
      encryptedTurnAvailable: Boolean(cache.encryptedTurnAvailable),
      provider: String(cache.provider || 'stun-default'),
    };
  };

  return getIceConfig;
}

module.exports = {
  DEFAULT_STUN_SERVERS,
  normalizeTurnUrls,
  hasTurnServer,
  buildStaticIceServers,
  decryptTurnPayloadNode,
  createIceServerProvider,
};
