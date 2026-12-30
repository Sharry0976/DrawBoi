'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  hasTurnServer,
  buildStaticIceServers,
  createIceServerProvider,
} = require('../../server/utils/iceServers');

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
