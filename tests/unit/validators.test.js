'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  validatePlayerName,
  validateRoomCode,
  validateSettings,
  validateStrokePayload,
  validateFillPayload,
  parseCustomWords,
} = require('../../server/utils/validators');

test('validatePlayerName enforces 2-16 chars and trims whitespace', () => {
  assert.equal(validatePlayerName('a').ok, false);
  assert.deepEqual(validatePlayerName('  Alex  '), { ok: true, value: 'Alex' });
  assert.equal(validatePlayerName('A'.repeat(30)).value.length, 16);
});

test('validateRoomCode enforces 6 uppercase alphanumeric chars', () => {
  assert.deepEqual(validateRoomCode('db7k2p'), { ok: true, value: 'DB7K2P' });
  assert.equal(validateRoomCode('ABC').ok, false);
});

test('validateSettings clamps bounds and preserves valid defaults', () => {
  const base = { rounds: 3, drawTime: 80, maxHints: 2, customWords: [], customWordsOnly: false };
  const next = validateSettings({ rounds: 99, drawTime: 999, maxHints: -3, customWords: 'cat, dog, cat, a' }, base);
  assert.equal(next.rounds, 6);
  assert.equal(next.drawTime, 80);
  assert.equal(next.maxHints, 0);
  assert.deepEqual(next.customWords, ['cat', 'dog']);
});

test('parseCustomWords deduplicates and trims entries', () => {
  assert.deepEqual(parseCustomWords('Pizza, pizza; TACO\nIce Cream'), ['Pizza', 'TACO', 'Ice Cream']);
});

test('validateStrokePayload clamps coordinates and brush sizes', () => {
  const stroke = validateStrokePayload({
    type: 'brush',
    strokeId: 's_123',
    color: '#ff00aa',
    size: 200,
    points: [{ x: -0.5, y: 1.8 }, { x: 0.25, y: 0.5 }],
  });
  assert.equal(stroke.size, 40);
  assert.equal(stroke.color, '#FF00AA');
  assert.deepEqual(stroke.points[0], { x: 0, y: 1 });
  assert.deepEqual(stroke.points[1], { x: 0.25, y: 0.5 });
  assert.equal(validateStrokePayload({ type: 'brush', points: [] }), null);
});

test('validateFillPayload validates color and clamps position', () => {
  const fill = validateFillPayload({ x: 2, y: -1, color: '#123456' });
  assert.deepEqual(fill, { type: 'fill', x: 1, y: 0, color: '#123456' });
});
