'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { calculateGuesserPoints, calculateDrawerPoints } = require('../../server/game/Scorer');

test('calculateGuesserPoints returns 500 at full time remaining', () => {
  assert.equal(calculateGuesserPoints(80, 80), 500);
});

test('calculateGuesserPoints returns 100 at zero time remaining', () => {
  assert.equal(calculateGuesserPoints(0, 80), 100);
});

test('calculateGuesserPoints scales linearly and clamps bounds', () => {
  assert.equal(calculateGuesserPoints(40, 80), 300);
  assert.equal(calculateGuesserPoints(100, 80), 500);
  assert.equal(calculateGuesserPoints(-5, 80), 100);
});

test('calculateDrawerPoints returns proportional share up to 300', () => {
  assert.equal(calculateDrawerPoints(0, 4), 0);
  assert.equal(calculateDrawerPoints(2, 4), 150);
  assert.equal(calculateDrawerPoints(4, 4), 300);
  assert.equal(calculateDrawerPoints(1, 0), 0);
  assert.equal(calculateDrawerPoints(6, 4), 300);
});
