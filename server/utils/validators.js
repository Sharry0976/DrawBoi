'use strict';

const {
  NAME_LIMITS,
  ROOM_CONFIG,
  GAME_SETTINGS,
  CANVAS_CONFIG,
  AVATARS,
} = require('../config/constants');
const { sanitizeName, collapseWhitespace } = require('./sanitize');

const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;
const STROKE_ID_RE = /^[a-zA-Z0-9_-]{1,40}$/;

function clampNumber(value, min, max, fallback) {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.min(max, Math.max(min, num));
}

function validatePlayerName(raw) {
  const name = sanitizeName(raw, NAME_LIMITS.MAX);
  if (name.length < NAME_LIMITS.MIN) {
    return { ok: false, error: `Name must be ${NAME_LIMITS.MIN}-${NAME_LIMITS.MAX} characters.` };
  }
  return { ok: true, value: name };
}

function validateAvatar(raw) {
  const defaultAvatar = {
    color: AVATARS.COLORS[0],
    icon: AVATARS.ICONS[0],
  };
  if (!raw || typeof raw !== 'object') return defaultAvatar;
  const color = typeof raw.color === 'string' && AVATARS.COLORS.includes(raw.color)
    ? raw.color
    : defaultAvatar.color;
  const icon = typeof raw.icon === 'string' && AVATARS.ICONS.includes(raw.icon)
    ? raw.icon
    : defaultAvatar.icon;
  return { color, icon };
}

function validateRoomCode(raw) {
  if (typeof raw !== 'string') return { ok: false, error: 'Invalid room code.' };
  const code = raw.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (code.length !== ROOM_CONFIG.CODE_LENGTH) {
    return { ok: false, error: `Room code must be ${ROOM_CONFIG.CODE_LENGTH} characters.` };
  }
  return { ok: true, value: code };
}

function parseCustomWords(raw) {
  let list = [];
  if (typeof raw === 'string') {
    list = raw.split(/[,;\n]/);
  } else if (Array.isArray(raw)) {
    list = raw;
  } else {
    return [];
  }

  const seen = new Set();
  const result = [];
  for (const item of list) {
    const cleaned = collapseWhitespace(typeof item === 'string' ? item : '')
      .slice(0, GAME_SETTINGS.CUSTOM_WORD_MAX_LENGTH);
    if (cleaned.length < 2) continue;
    const key = cleaned.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(cleaned);
    if (result.length >= GAME_SETTINGS.CUSTOM_WORDS_MAX) break;
  }
  return result;
}

function validateSettings(raw, currentSettings) {
  if (!raw || typeof raw !== 'object') {
    return { ...currentSettings };
  }

  const rounds = Math.round(clampNumber(
    raw.rounds,
    GAME_SETTINGS.ROUNDS.MIN,
    GAME_SETTINGS.ROUNDS.MAX,
    currentSettings.rounds,
  ));

  const requestedTime = Number(raw.drawTime);
  const drawTime = GAME_SETTINGS.DRAW_TIME.OPTIONS.includes(requestedTime)
    ? requestedTime
    : currentSettings.drawTime;

  const maxHints = Math.round(clampNumber(
    raw.maxHints,
    GAME_SETTINGS.MAX_HINTS.MIN,
    GAME_SETTINGS.MAX_HINTS.MAX,
    currentSettings.maxHints,
  ));

  const customWords = raw.customWords !== undefined
    ? parseCustomWords(raw.customWords)
    : [...currentSettings.customWords];

  const customWordsOnly = raw.customWordsOnly !== undefined
    ? Boolean(raw.customWordsOnly)
    : currentSettings.customWordsOnly;

  return {
    rounds,
    drawTime,
    maxHints,
    customWords,
    customWordsOnly,
  };
}

function validateHexColor(raw, fallback = '#111827') {
  if (typeof raw === 'string' && HEX_COLOR_RE.test(raw)) {
    return raw.toUpperCase();
  }
  return fallback;
}

function validateNormalizedPoint(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const x = Number(raw.x);
  const y = Number(raw.y);
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
  return {
    x: Number(Math.min(1, Math.max(0, x)).toFixed(4)),
    y: Number(Math.min(1, Math.max(0, y)).toFixed(4)),
  };
}

function validateStrokePayload(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const type = raw.type === 'eraser' ? 'eraser' : 'brush';
  const strokeId = typeof raw.strokeId === 'string' && STROKE_ID_RE.test(raw.strokeId)
    ? raw.strokeId
    : null;
  if (!strokeId) return null;

  if (!Array.isArray(raw.points) || raw.points.length === 0) return null;
  const points = [];
  const limit = Math.min(raw.points.length, CANVAS_CONFIG.MAX_POINTS_PER_PACKET);
  for (let i = 0; i < limit; i++) {
    const pt = validateNormalizedPoint(raw.points[i]);
    if (pt) points.push(pt);
  }
  if (points.length === 0) return null;

  const size = Math.round(clampNumber(
    raw.size,
    CANVAS_CONFIG.BRUSH_MIN_SIZE,
    CANVAS_CONFIG.BRUSH_MAX_SIZE,
    6,
  ));
  const color = type === 'eraser'
    ? CANVAS_CONFIG.BACKGROUND_COLOR
    : validateHexColor(raw.color, '#111827');

  return {
    type,
    strokeId,
    points,
    color,
    size,
    isStart: Boolean(raw.isStart),
    isEnd: Boolean(raw.isEnd),
  };
}

function validateFillPayload(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const pt = validateNormalizedPoint(raw);
  if (!pt) return null;
  const color = validateHexColor(raw.color, '#111827');
  return {
    type: 'fill',
    x: pt.x,
    y: pt.y,
    color,
  };
}

module.exports = {
  clampNumber,
  validatePlayerName,
  validateAvatar,
  validateRoomCode,
  parseCustomWords,
  validateSettings,
  validateHexColor,
  validateNormalizedPoint,
  validateStrokePayload,
  validateFillPayload,
};
