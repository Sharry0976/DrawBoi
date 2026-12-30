'use strict';

const DEFAULT_STUN_SERVERS = [
  { urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] },
];

function parseList(raw) {
  if (typeof raw !== 'string') return [];
  return raw
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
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

  const turnUrls = parseList(env.TURN_URLS);
  if (turnUrls.length > 0) {
    const turnEntry = { urls: turnUrls };
    if (env.TURN_USERNAME) turnEntry.username = String(env.TURN_USERNAME);
    if (env.TURN_CREDENTIAL) turnEntry.credential = String(env.TURN_CREDENTIAL);
    servers.push(turnEntry);
  }

  return servers;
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
 * 3. Static TURN/STUN env vars (TURN_URLS + TURN_USERNAME + TURN_CREDENTIAL, STUN_URLS)
 * 4. Default Google STUN fallback
 */
function createIceServerProvider({
  env = process.env,
  fetchImpl = globalThis.fetch,
  cacheTtlMs = 5 * 60_000,
} = {}) {
  let cache = null;
  let cacheExpiresAt = 0;

  return async function getIceConfig() {
    const now = Date.now();
    if (cache && now < cacheExpiresAt) {
      return cache;
    }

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

    // Priority 3: Static TURN/STUN env vars (or default Google STUN)
    if (!iceServers) {
      iceServers = buildStaticIceServers(env);
      provider = hasTurnServer(iceServers) ? 'static-turn' : 'stun-default';
    }

    const config = {
      iceServers,
      iceTransportPolicy: hasTurnServer(iceServers) ? iceTransportPolicy : 'all',
      turnConfigured: hasTurnServer(iceServers),
      provider,
    };

    cache = config;
    // Cache shorter if falling back unexpectedly; normal TTL when configured cleanly.
    const ttl = (provider === 'stun-default' && (env.CLOUDFLARE_TURN_KEY_ID || env.METERED_API_KEY))
      ? 30_000
      : cacheTtlMs;
    cacheExpiresAt = now + ttl;

    return config;
  };
}

module.exports = {
  DEFAULT_STUN_SERVERS,
  hasTurnServer,
  buildStaticIceServers,
  createIceServerProvider,
};
