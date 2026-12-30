'use strict';

const { DEFAULT_WORDS } = require('../data/words');
const { normalizeGuess } = require('../utils/sanitize');

/**
 * Computes standard Levenshtein edit distance between two strings.
 */
function levenshtein(a, b) {
  if (a === b) return 0;
  if (a.length === 0) return b.length;
  if (b.length === 0) return a.length;

  let prev = new Array(b.length + 1);
  let curr = new Array(b.length + 1);
  for (let j = 0; j <= b.length; j++) prev[j] = j;

  for (let i = 1; i <= a.length; i++) {
    curr[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(
        prev[j] + 1,
        curr[j - 1] + 1,
        prev[j - 1] + cost,
      );
    }
    const tmp = prev;
    prev = curr;
    curr = tmp;
  }
  return prev[b.length];
}

/**
 * Builds the active word pool from default and/or custom words.
 */
function buildWordPool(settings = {}) {
  const custom = Array.isArray(settings.customWords) ? settings.customWords : [];
  if (settings.customWordsOnly && custom.length > 0) {
    return [...custom];
  }
  if (custom.length === 0) {
    return [...DEFAULT_WORDS];
  }
  const seen = new Set();
  const pool = [];
  for (const w of [...custom, ...DEFAULT_WORDS]) {
    const key = normalizeGuess(w);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    pool.push(w);
  }
  return pool;
}

/**
 * Picks up to `count` unique candidate words, preferring words not yet used in the match.
 */
function pickChoices(count, settings = {}, usedWords = new Set()) {
  const pool = buildWordPool(settings);
  let available = pool.filter((w) => !usedWords.has(normalizeGuess(w)));

  if (available.length < count) {
    usedWords.clear();
    available = [...pool];
  }

  // Fisher-Yates shuffle on a copy for unbiased selection
  const shuffled = [...available];
  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const tmp = shuffled[i];
    shuffled[i] = shuffled[j];
    shuffled[j] = tmp;
  }

  return shuffled.slice(0, Math.min(count, shuffled.length));
}

/**
 * Returns character indices eligible to be masked/revealed (letters & digits).
 * Spaces and punctuation (like hyphens) are always shown as-is.
 */
function getRevealableIndices(word) {
  const indices = [];
  for (let i = 0; i < word.length; i++) {
    if (/[\p{L}\p{N}]/u.test(word[i])) {
      indices.push(i);
    }
  }
  return indices;
}

/**
 * Builds an underscore mask string preserving spaces and punctuation.
 * Example: "ice cream", Set([0]) -> "i _ _   _ _ _ _ _" (rendered per-char joined by single space)
 */
function createMask(word, revealedIndices = new Set()) {
  if (!word) return '';
  return word
    .split('')
    .map((ch, idx) => {
      if (!/[\p{L}\p{N}]/u.test(ch)) {
        return ch === ' ' ? '  ' : ch;
      }
      return revealedIndices.has(idx) ? ch : '_';
    })
    .join(' ');
}

/**
 * Picks one unrevealed letter index while avoiding revealing the entire word.
 * Returns the newly revealed index or null if no safe reveal remains.
 */
function revealNextIndex(word, revealedIndices) {
  const all = getRevealableIndices(word);
  // Keep at least half (rounded up, min 1) hidden when possible.
  const maxAllowed = Math.max(0, Math.min(all.length - 1, Math.floor(all.length * 0.5)));
  if (revealedIndices.size >= maxAllowed) return null;

  const hidden = all.filter((i) => !revealedIndices.has(i));
  if (hidden.length === 0) return null;

  const pick = hidden[Math.floor(Math.random() * hidden.length)];
  revealedIndices.add(pick);
  return pick;
}

/**
 * Evaluates a player's guess against the secret word.
 * Returns: "exact" | "close" | "miss"
 */
function evaluateGuess(rawGuess, secretWord) {
  const guess = normalizeGuess(rawGuess);
  const target = normalizeGuess(secretWord);
  if (!guess || !target) return 'miss';
  if (guess === target) return 'exact';

  const distance = levenshtein(guess, target);
  const closeThreshold = target.length >= 7 ? 2 : 1;
  if (distance <= closeThreshold && target.length >= 3) {
    return 'close';
  }
  return 'miss';
}

module.exports = {
  levenshtein,
  buildWordPool,
  pickChoices,
  getRevealableIndices,
  createMask,
  revealNextIndex,
  evaluateGuess,
};
