'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const test = require('node:test');
const assert = require('node:assert/strict');
const {
  normalizeTurnUrls,
  hasTurnServer,
  buildStaticIceServers,
  decryptTurnPayloadNode,
  createIceServerProvider,
} = require('../../server/utils/iceServers');

test('normalizeTurnUrls auto-prepends turn: for bare host:port entries', () => {
  assert.deepEqual(
    normalizeTurnUrls('free.expressturn.com:3478, turns:relay.example.com:5349'),
    ['turn:free.expressturn.com:3478', 'turns:relay.example.com:5349'],
  );
});

test('hasTurnServer distinguishes STUN-only vs TURN configs', () => {
  assert.equal(hasTurnServer([{ urls: 'stun:stun.l.google.com:19302' }]), false);
  assert.equal(hasTurnServer([{ urls: ['turn:relay.example.com:443?transport=tcp'] }]), true);
  assert.equal(hasTurnServer([{ urls: 'turns:relay.example.com:443' }]), true);
});

test('buildStaticIceServers falls back to Google STUN and supports static TURN env vars', () => {
  const stunOnly = buildStaticIceServers({});
  assert.equal(hasTurnServer(stunOnly), false);

  const withTurn = buildStaticIceServers({
    TURN_URLS: 'turn:a.example.com:80, turns:a.example.com:443',
    TURN_USERNAME: 'u1',
    TURN_CREDENTIAL: 'p1',
  });
  assert.equal(hasTurnServer(withTurn), true);
  assert.equal(withTurn[1].username, 'u1');
  assert.equal(withTurn[1].credential, 'p1');
  assert.deepEqual(withTurn[1].urls, ['turn:a.example.com:80', 'turns:a.example.com:443']);
});

test('createIceServerProvider fetches Cloudflare ephemeral TURN creds and caches result', async () => {
  let calls = 0;
  const fakeFetch = async (url) => {
    calls += 1;
    assert.ok(url.includes('rtc.live.cloudflare.com'));
    return {
      ok: true,
      async json() {
        return {
          iceServers: [
            { urls: ['stun:stun.cloudflare.com:3478'] },
            { urls: ['turn:turn.cloudflare.com:3478?transport=udp'], username: 'cf-u', credential: 'cf-p' },
          ],
        };
      },
    };
  };

  const getIce = createIceServerProvider({
    env: {
      CLOUDFLARE_TURN_KEY_ID: 'key123',
      CLOUDFLARE_TURN_API_TOKEN: 'tok456',
      FORCE_TURN_RELAY: 'true',
    },
    fetchImpl: fakeFetch,
  });

  const first = await getIce();
  const second = await getIce();
  assert.equal(calls, 1);
  assert.equal(first.provider, 'cloudflare');
  assert.equal(first.turnConfigured, true);
  assert.equal(first.iceTransportPolicy, 'relay');
  assert.deepEqual(second, first);
});

test('createIceServerProvider fetches Metered dynamic TURN creds', async () => {
  const fakeFetch = async (url) => {
    assert.ok(url.includes('myapp.metered.live/api/v1/turn/credentials'));
    return {
      ok: true,
      async json() {
        return [{ urls: 'turn:global.relay.metered.ca:80', username: 'm-u', credential: 'm-p' }];
      },
    };
  };

  const getIce = createIceServerProvider({
    env: { METERED_DOMAIN: 'myapp.metered.live', METERED_API_KEY: 'abc' },
    fetchImpl: fakeFetch,
  });

  const cfg = await getIce();
  assert.equal(cfg.provider, 'metered');
  assert.equal(cfg.turnConfigured, true);
  assert.equal(cfg.iceTransportPolicy, 'all');
});

test('createIceServerProvider gracefully falls back to STUN if TURN API fails', async () => {
  const failingFetch = async () => {
    throw new Error('network down');
  };

  const getIce = createIceServerProvider({
    env: { METERED_DOMAIN: 'myapp.metered.live', METERED_API_KEY: 'abc', FORCE_TURN_RELAY: 'true' },
    fetchImpl: failingFetch,
  });

  const cfg = await getIce();
  assert.equal(cfg.provider, 'stun-default');
  assert.equal(cfg.turnConfigured, false);
  // Never force relay when no TURN server is actually present
  assert.equal(cfg.iceTransportPolicy, 'all');
});

test('Web Crypto encryptTurnConfig round-trips with Node decryptTurnPayloadNode and server loader', async () => {
  const cryptoModPath = path.join(__dirname, '..', '..', 'public', 'js', 'turnCrypto.js');
  const source = fs.readFileSync(cryptoModPath, 'utf8');
  const dataUrl = `data:text/javascript;base64,${Buffer.from(source, 'utf8').toString('base64')}`;
  const { encryptTurnConfig, decryptTurnConfig } = await import(dataUrl);

  const sample = {
    urls: 'free.expressturn.com:3478, turn:free.expressturn.com:3478?transport=tcp',
    username: 'demo-user',
    credential: 'demo-secret-value',
  };
  const payload = await encryptTurnConfig(sample, 'spy-pass-2026', 10_000);
  assert.equal(payload.kdf, 'PBKDF2-SHA256');

  const nodeDecoded = decryptTurnPayloadNode(payload, 'spy-pass-2026');
  assert.deepEqual(nodeDecoded.urls, [
    'turn:free.expressturn.com:3478',
    'turn:free.expressturn.com:3478?transport=tcp',
  ]);
  assert.equal(nodeDecoded.username, 'demo-user');
  assert.equal(nodeDecoded.credential, 'demo-secret-value');

  const webDecoded = await decryptTurnConfig(payload, 'spy-pass-2026');
  assert.deepEqual(webDecoded, nodeDecoded);

  assert.throws(() => decryptTurnPayloadNode(payload, 'wrong-pass'), /Wrong TURN_PASSPHRASE/);

  const tmpFile = path.join(os.tmpdir(), `drawboi-turn-${Date.now()}.enc.json`);
  fs.writeFileSync(tmpFile, JSON.stringify(payload), 'utf8');
  try {
    const getIce = createIceServerProvider({
      env: { TURN_PASSPHRASE: 'spy-pass-2026' },
      encryptedTurnPath: tmpFile,
    });
    const cfg = await getIce();
    assert.equal(cfg.provider, 'encrypted-server');
    assert.equal(cfg.turnConfigured, true);
    assert.equal(cfg.encryptedTurnAvailable, true);
  } finally {
    fs.unlinkSync(tmpFile);
  }
});
