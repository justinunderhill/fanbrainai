import { getOutcome } from '@/lib/utils';
import type { MatchWithTeams, Prediction } from '@/lib/types';

/**
 * Gentler scoring (5/4/3/1) applies to matches kicking off from this instant:
 * Monday 28 December 2026, 00:00 SAST. Earlier matches keep the classic 5/3/0
 * rules. The settle job re-scores every final prediction on each run, so tying
 * the rules to kickoff (not to when settlement runs) is what keeps past points,
 * including the World Cup tables, exactly as they were.
 */
export const GENTLE_SCORING_FROM = '2026-12-27T22:00:00Z';

export type ScoringRules = 'classic' | 'gentle';

export function scoringRulesFor(kickoffTime: string): ScoringRules {
  return new Date(kickoffTime).getTime() >= Date.parse(GENTLE_SCORING_FROM) ? 'gentle' : 'classic';
}

export type ScoreInput = {
  /** Match kickoff (ISO), which picks the scoring rules. */
  kickoffTime: string;
  predictedHomeScore: number;
  predictedAwayScore: number;
  actualHomeScore: number;
  actualAwayScore: number;
  /**
   * The side that actually advanced, for knockout matches level after 90'/ET and
   * decided on penalties. When set, it overrides the scoreline-derived outcome so a
   * fan who called the advancing team banks the "right result" tier even though the
   * full-time scoreline reads as a draw. Left undefined/null for genuine draws (the
   * sync only knows a winner when football-data reports one — group draws stay draws).
   */
  actualWinnerSide?: 'HOME' | 'AWAY' | null;
  /**
   * The side the fan called to advance on penalties, for a level knockout prediction.
   * Mirror of actualWinnerSide on the prediction side: when set it overrides the fan's
   * scoreline-derived outcome (which would read DRAW) so a level knockout pick can match
   * a penalty result. Only ever set when the predicted scoreline is level (the form gates
   * it), so a decisive prediction is unaffected.
   */
  predictedWinnerSide?: 'HOME' | 'AWAY' | null;
};

/** Map a winning team id onto HOME/AWAY for a match, or null if it isn't either side. */
export function winnerSide(
  winnerTeamId: string | null,
  homeTeamId: string,
  awayTeamId: string,
): 'HOME' | 'AWAY' | null {
  if (winnerTeamId === homeTeamId) return 'HOME';
  if (winnerTeamId === awayTeamId) return 'AWAY';
  return null;
}

export function scorePrediction(input: ScoreInput) {
  // A penalty call (level scoreline + chosen advancing side) counts as that side, not a
  // draw; otherwise fall back to the scoreline outcome. Symmetric on both sides so a
  // "1–1, France through" prediction can match a "1–1, France advanced" result.
  const predictedOutcome = input.predictedWinnerSide ?? getOutcome(input.predictedHomeScore, input.predictedAwayScore);
  const actualOutcome = input.actualWinnerSide ?? getOutcome(input.actualHomeScore, input.actualAwayScore);
  const exactScore =
    input.predictedHomeScore === input.actualHomeScore &&
    input.predictedAwayScore === input.actualAwayScore;

  if (exactScore) return 5;

  if (scoringRulesFor(input.kickoffTime) === 'classic') {
    return predictedOutcome === actualOutcome ? 3 : 0;
  }

  // Gentle rules: the right result earns 4 if the winning margin also matches
  // (any non-exact correct draw has a margin of 0, so it earns 4 too), else 3.
  // A wrong result still earns 1 for getting either team's goals right.
  if (predictedOutcome === actualOutcome) {
    const sameMargin =
      input.predictedHomeScore - input.predictedAwayScore === input.actualHomeScore - input.actualAwayScore;
    return sameMargin ? 4 : 3;
  }
  if (input.predictedHomeScore === input.actualHomeScore || input.predictedAwayScore === input.actualAwayScore) {
    return 1;
  }
  return 0;
}

/**
 * Visual treatment for a settled prediction's points. Shared by My Picks, the
 * results recap and share cards. `tone` lets non-Tailwind surfaces (OG images)
 * pick a matching colour.
 */
export function pointsBadge(points: number) {
  if (points >= 5) return { label: '+5 · Exact score', tone: 'exact', cls: 'border-emerald-400/40 bg-emerald-400/15 text-emerald-200' } as const;
  if (points === 4) return { label: '+4 · Right result and margin', tone: 'result', cls: 'border-amber-400/40 bg-amber-400/15 text-amber-200' } as const;
  if (points === 3) return { label: '+3 · Right result', tone: 'result', cls: 'border-amber-400/40 bg-amber-400/15 text-amber-200' } as const;
  if (points === 1) return { label: '+1 · One score right', tone: 'partial', cls: 'border-sky-400/40 bg-sky-400/15 text-sky-200' } as const;
  return { label: '0 pts', tone: 'none', cls: 'border-white/15 bg-white/5 text-gray-400' } as const;
}

/** A pick "called it" when it got the result right (3+ points under either rules). */
export function calledResult(points: number) {
  return points >= 3;
}

/**
 * Prediction streak: a 🔥 "correct calls in a row" stat (the #1 retention mechanic
 * in comparable apps). A pick counts as correct when it got the result right (right outcome
 * or exact score). `current` is the trailing run on the most-recently-settled picks;
 * `best` is the longest run anywhere in the settled history.
 *
 * Pure + chronological: settled picks are ordered by kickoff so a later wrong pick
 * resets the current streak. Reused by the results recap and the profile chip.
 */
export function currentStreak(
  settled: { prediction: Pick<Prediction, 'points_awarded'>; match: Pick<MatchWithTeams, 'kickoff_time'> }[],
): { current: number; best: number } {
  const ordered = [...settled].sort(
    (a, b) => new Date(a.match.kickoff_time).getTime() - new Date(b.match.kickoff_time).getTime(),
  );

  let current = 0;
  let best = 0;
  let run = 0;
  for (const { prediction } of ordered) {
    if (calledResult(prediction.points_awarded)) {
      run += 1;
      best = Math.max(best, run);
    } else {
      run = 0;
    }
    current = run;
  }

  return { current, best };
}
