'use strict';

const PHASES = Object.freeze({
  LOBBY: 'LOBBY',
  WORD_SELECT: 'WORD_SELECT',
  DRAWING: 'DRAWING',
  TURN_END: 'TURN_END',
  GAME_END: 'GAME_END',
});

const PLAYER_LIMITS = Object.freeze({
  MIN: 2,
  MAX: 12,
});

const NAME_LIMITS = Object.freeze({
  MIN: 2,
  MAX: 16,
});

const ROOM_CONFIG = Object.freeze({
  CODE_LENGTH: 6,
  CODE_ALPHABET: 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789',
  IDLE_TTL_MS: 60_000,
  MAX_CODE_ATTEMPTS: 50,
});

const GAME_SETTINGS = Object.freeze({
  ROUNDS: { MIN: 2, MAX: 6, DEFAULT: 3 },
  DRAW_TIME: { OPTIONS: [45, 60, 80, 100, 120], DEFAULT: 80 },
  MAX_HINTS: { MIN: 0, MAX: 3, DEFAULT: 2 },
  WORD_CHOICES_COUNT: 3,
  WORD_SELECT_SECONDS: 15,
  TURN_END_SECONDS: 5,
  CUSTOM_WORDS_MAX: 200,
  CUSTOM_WORD_MAX_LENGTH: 32,
});

// Fraction of drawTime remaining at which each progressive hint fires.
const HINT_REMAINING_RATIOS = Object.freeze({
  0: [],
  1: [0.5],
  2: [0.5, 0.25],
  3: [0.65, 0.45, 0.25],
});

const CANVAS_CONFIG = Object.freeze({
  WIDTH: 800,
  HEIGHT: 600,
  MAX_HISTORY: 500,
  MAX_POINTS_PER_PACKET: 200,
  MAX_POINTS_PER_STROKE: 2500,
  BRUSH_MIN_SIZE: 1,
  BRUSH_MAX_SIZE: 40,
  BRUSH_SIZES: [3, 6, 12, 20, 32],
  BACKGROUND_COLOR: '#FFFFFF',
  PALETTE: [
    '#111827', '#FFFFFF', '#6B7280', '#D1D5DB',
    '#EF4444', '#991B1B', '#F97316', '#F59E0B',
    '#FDE047', '#84CC16', '#22C55E', '#15803D',
    '#06B6D4', '#3B82F6', '#1D4ED8', '#6366F1',
    '#A855F7', '#EC4899', '#92400E', '#FDBA74',
  ],
});

const CHAT_CONFIG = Object.freeze({
  MAX_LENGTH: 120,
  RATE_LIMIT: { MAX: 5, WINDOW_MS: 3000 },
});

const DRAW_RATE_LIMIT = Object.freeze({
  MAX: 120,
  WINDOW_MS: 1000,
});

const VOICE_RATE_LIMIT = Object.freeze({
  MAX: 80,
  WINDOW_MS: 5000,
});

const VOICE_CONFIG = Object.freeze({
  MAX_SDP_LENGTH: 30_000,
  MAX_CANDIDATE_LENGTH: 4_000,
});

const SCORING = Object.freeze({
  GUESSER_BASE: 100,
  GUESSER_TIME_BONUS_MAX: 400,
  DRAWER_MAX: 300,
});

const AVATARS = Object.freeze({
  COLORS: [
    '#EF4444', '#F97316', '#F59E0B', '#22C55E',
    '#06B6D4', '#3B82F6', '#6366F1', '#A855F7',
    '#EC4899', '#14B8A6', '#E11D48', '#475569',
  ],
  ICONS: ['fox', 'cat', 'frog', 'duck', 'owl', 'bear', 'star', 'ghost', 'bolt', 'rocket', 'pizza', 'brush'],
});

module.exports = {
  PHASES,
  PLAYER_LIMITS,
  NAME_LIMITS,
  ROOM_CONFIG,
  GAME_SETTINGS,
  HINT_REMAINING_RATIOS,
  CANVAS_CONFIG,
  CHAT_CONFIG,
  DRAW_RATE_LIMIT,
  VOICE_RATE_LIMIT,
  VOICE_CONFIG,
  SCORING,
  AVATARS,
};
