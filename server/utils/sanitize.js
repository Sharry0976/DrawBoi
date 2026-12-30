'use strict';

/**
 * Collapses consecutive whitespace and trims leading/trailing spaces.
 */
function collapseWhitespace(value) {
  if (typeof value !== 'string') return '';
  return value.replace(/[\u0000-\u001F\u007F]/g, '').replace(/\s+/g, ' ').trim();
}

/**
 * Normalizes a word or guess for case-insensitive comparison.
 */
function normalizeGuess(value) {
  return collapseWhitespace(value)
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '');
}

/**
 * Sanitizes a player display name (strips control chars, caps length).
 */
function sanitizeName(value, maxLength = 16) {
  return collapseWhitespace(value).slice(0, maxLength);
}

/**
 * Sanitizes a chat message (strips control chars, caps length).
 */
function sanitizeChatText(value, maxLength = 120) {
  return collapseWhitespace(value).slice(0, maxLength);
}

/**
 * Escapes HTML special characters for safe fallback contexts.
 * (Client UI also strictly uses textContent rather than innerHTML.)
 */
function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (ch) => {
    switch (ch) {
      case '&': return '&amp;';
      case '<': return '&lt;';
      case '>': return '&gt;';
      case '"': return '&quot;';
      case "'": return '&#39;';
      default: return ch;
    }
  });
}

module.exports = {
  collapseWhitespace,
  normalizeGuess,
  sanitizeName,
  sanitizeChatText,
  escapeHtml,
};
