/**
 * Pure scoring and scorecard calculation functions.
 * Encapsulates the tournament, standard, and timeout scoring rules.
 */

import { DEFAULT_PAR, DEFAULT_PENALTY } from './constants.js';
import { TUNING } from './tuning.js';

/**
 * Calculates the score for a hole a player missed (disconnected past the hole's close, or arrived late).
 * Owner decision 2026-11-29 (#444): par + the hole's timeout penalty + missedHolePenalty, never less than the
 * strokes already taken on the hole. Always exactly missedHolePenalty worse than timing out on the same hole,
 * so missing play never improves a score. Example: a missed par 3 with timeout penalty 3 scores 3 + 3 + 2 = 8.
 *
 * @param {number} [par=DEFAULT_PAR] Putt par
 * @param {number} [penalty=DEFAULT_PENALTY] The putt's timeout penalty
 * @param {number} [missedPenalty=TUNING.scoring.missedHolePenalty] Extra strokes for missing the hole (room rule)
 * @param {number} [strokes=0] Strokes already taken on the hole
 * @returns {number} Final recorded score for the missed hole
 */
export function calculateMissedHoleScore(par = DEFAULT_PAR, penalty = DEFAULT_PENALTY, missedPenalty = TUNING.scoring.missedHolePenalty, strokes = 0) {
  const extra = Number.isFinite(Number(missedPenalty)) && missedPenalty !== null && missedPenalty !== '' ? Math.max(0, Number(missedPenalty)) : TUNING.scoring.missedHolePenalty;
  const safeStrokes = Number.isFinite(Number(strokes)) && strokes !== null && strokes !== '' ? Math.max(0, Number(strokes)) : 0;
  return Math.max(safeStrokes, calculateTimeoutScore(0, par, penalty) + extra);
}

/**
 * Calculates timeout score for an unfinished putt.
 * Formula (P26 baseline): Math.max(strokesTaken, par + penalty).
 *
 * @param {number} strokes Strokes taken before timeout
 * @param {number} [par=DEFAULT_PAR] Putt par
 * @param {number} [penalty=DEFAULT_PENALTY] Timeout penalty
 * @returns {number} Final recorded score for the putt
 */
export function calculateTimeoutScore(strokes, par = DEFAULT_PAR, penalty = DEFAULT_PENALTY) {
  const finiteOr = (value, fallback) => (Number.isFinite(Number(value)) && value !== null && value !== '' ? Number(value) : fallback);
  const safeStrokes = Math.max(0, finiteOr(strokes, 0));
  const safePar = Math.max(1, finiteOr(par, DEFAULT_PAR));
  // A penalty of 0 is valid (courses allow 0..10), so only fall back when missing or non-numeric.
  const safePenalty = Math.max(0, finiteOr(penalty, DEFAULT_PENALTY));
  return Math.max(safeStrokes, safePar + safePenalty);
}

/**
 * Validates whether a score entry represents a timeout.
 * @param {number|string} scoreEntry
 * @returns {boolean}
 */
export function isTimeoutScore(scoreEntry) {
  return typeof scoreEntry === 'string' && scoreEntry.endsWith('*');
}

/**
 * Formats a score entry for the scorecard UI.
 * e.g., 1 -> "1", timeout 5 with par 2 + pen 3 -> "2+3*", or missed par 3 (pen 3, missed +2) -> "8!"
 *
 * @param {number} score Recorded numerical score
 * @param {boolean} timedOut Whether this was scored via timeout
 * @param {number} par Putt par
 * @param {number} penalty Timeout penalty
 * @param {boolean} [missed=false] Whether this hole was missed
 * @returns {string} Formatted scorecard string
 */
export function formatScoreEntry(score, timedOut, par, penalty, missed = false) {
  if (missed) {
    return `${score}!`;
  }
  if (timedOut) {
    return `${par}+${penalty}*`;
  }
  return String(score);
}

/**
 * Calculates a player's scorecard summary.
 *
 * @param {Array<{ strokes: number, timedOut: boolean, par: number, missed?: boolean }>} holes
 * @returns {{
 *   totalStrokes: number,
 *   totalPar: number,
 *   relativeToPar: number,
 *   relativeFormatted: string,
 *   holeInOnes: number,
 *   timeouts: number,
 *   missedHoles: number,
 *   completedHoles: number
 * }}
 */
export function summarizeScorecard(holes) {
  let totalStrokes = 0;
  let totalPar = 0;
  let holeInOnes = 0;
  let timeouts = 0;
  let missedHoles = 0;
  let completedHoles = 0;

  for (const hole of holes) {
    if (!hole || hole.strokes == null) continue;
    completedHoles++;
    totalStrokes += hole.strokes;
    totalPar += hole.par;
    if (hole.missed) {
      missedHoles++;
    } else if (hole.timedOut) {
      timeouts++;
    } else if (hole.strokes === 1) {
      holeInOnes++;
    }
  }

  const relativeToPar = totalStrokes - totalPar;
  let relativeFormatted = 'E';
  if (relativeToPar > 0) relativeFormatted = `+${relativeToPar}`;
  else if (relativeToPar < 0) relativeFormatted = `${relativeToPar}`;

  return {
    totalStrokes,
    totalPar,
    relativeToPar,
    relativeFormatted,
    holeInOnes,
    timeouts,
    missedHoles,
    completedHoles,
  };
}

/**
 * Ranks a list of players by total score (lowest strokes first).
 *
 * @param {Array<{ id: string, name: string, totalStrokes: number, holeInOnes: number }>} players
 * @returns {Array<{ id: string, name: string, totalStrokes: number, rank: number, isLeader: boolean }>}
 */
export function rankPlayers(players) {
  const sorted = [...players].sort((a, b) => {
    if (a.totalStrokes !== b.totalStrokes) return a.totalStrokes - b.totalStrokes;
    // Tie-break: more hole-in-ones ranks higher
    if (b.holeInOnes !== a.holeInOnes) return b.holeInOnes - a.holeInOnes;
    return a.name.localeCompare(b.name);
  });

  const lowestScore = sorted[0]?.totalStrokes ?? 0;
  return sorted.map((p, idx) => ({
    ...p,
    rank: idx + 1,
    isLeader: p.totalStrokes === lowestScore,
  }));
}
