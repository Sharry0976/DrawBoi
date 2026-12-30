'use strict';

const { SCORING } = require('../config/constants');

/**
 * Points awarded to a player who correctly guesses the secret word.
 * Formula: 100 + floor(400 * (timeRemaining / drawTime))
 */
function calculateGuesserPoints(timeRemainingSec, drawTimeSec) {
  const safeDrawTime = Math.max(1, Number(drawTimeSec) || 1);
  const ratio = Math.min(1, Math.max(0, (Number(timeRemainingSec) || 0) / safeDrawTime));
  return SCORING.GUESSER_BASE + Math.floor(SCORING.GUESSER_TIME_BONUS_MAX * ratio);
}

/**
 * Points awarded to the active drawer at turn end.
 * Formula: floor(300 * (correctGuessers / eligibleGuessers))
 */
function calculateDrawerPoints(correctGuessers, eligibleGuessers) {
  const eligible = Number(eligibleGuessers) || 0;
  if (eligible <= 0) return 0;
  const correct = Math.min(eligible, Math.max(0, Number(correctGuessers) || 0));
  return Math.floor(SCORING.DRAWER_MAX * (correct / eligible));
}

module.exports = {
  calculateGuesserPoints,
  calculateDrawerPoints,
};
