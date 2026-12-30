'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const WordService = require('../../server/game/WordService');

test('levenshtein calculates edit distances accurately', () => {
  assert.equal(WordService.levenshtein('cat', 'cat'), 0);
  assert.equal(WordService.levenshtein('cat', 'bat'), 1);
  assert.equal(WordService.levenshtein('elephant', 'elefant'), 2);
  assert.equal(WordService.levenshtein('', 'abc'), 3);
});

test('evaluateGuess handles exact, close, and miss cases', () => {
  assert.equal(WordService.evaluateGuess('  Ice   Cream ', 'ice cream'), 'exact');
  assert.equal(WordService.evaluateGuess('piza', 'pizza'), 'close');
  assert.equal(WordService.evaluateGuess('elefant', 'elephant'), 'close'); // len >= 7 allows distance 2
  assert.equal(WordService.evaluateGuess('rocket', 'banana'), 'miss');
});

test('createMask preserves spaces and hyphens and reveals indices', () => {
  const mask1 = WordService.createMask('ice cream', new Set());
  assert.equal(mask1, '_ _ _    _ _ _ _ _');

  const mask2 = WordService.createMask('yo-yo', new Set([0]));
  assert.equal(mask2, 'y _ - _ _');
});

test('revealNextIndex never reveals the whole word', () => {
  const revealed = new Set();
  const word = 'apple';
  for (let i = 0; i < 10; i++) {
    WordService.revealNextIndex(word, revealed);
  }
  assert.ok(revealed.size <= 2);
  assert.ok(revealed.size >= 1);
});

test('pickChoices respects customWordsOnly', () => {
  const choices = WordService.pickChoices(3, {
    customWords: ['alpha', 'beta', 'gamma'],
    customWordsOnly: true,
  }, new Set());
  assert.equal(choices.length, 3);
  for (const w of choices) {
    assert.ok(['alpha', 'beta', 'gamma'].includes(w));
  }
});
