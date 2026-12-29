import type { SupabaseClient } from '@supabase/supabase-js';
import { getSixTable } from '@/lib/data/public';
import { roundNumberAt } from '@/lib/rounds';
import { rankRows, type SixTableRow } from '@/lib/tables';
import type { MatchStatus } from '@/lib/types';
import { shortTeamName } from '@/lib/utils';

/** One of the player's Weekly Six picks, with its match. */
export type RecapPick = {
  predicted_home_score: number;
  predicted_away_score: number;
  points_awarded: number;
  bonus_points: number;
  match: {
    status: MatchStatus;
    kickoff_time: string;
    home_score: number | null;
    away_score: number | null;
    home_team: { name: string };
    away_team: { name: string };
  };
};

export type RoundRecap = {
  round: number;
  points: number;
  rank: number;
  /** Rows on the round table, the Brain included. */
  entrants: number;
  /** The Brain's points, or null if it had no scored picks. */
  brainPoints: number | null;
  bestCall: { fixture: string; predicted: string; actual: string; points: number; bigCall: boolean } | null;
  /** The player's picks still waiting for a result (a late or postponed match). */
  waiting: number;
};

/** Select list for RecapPick rows; filter on match.round_matches.round.number. */
export const RECAP_PICK_SELECT =
  'predicted_home_score, predicted_away_score, points_awarded, bonus_points, ' +
  'match:matches!inner(status, kickoff_time, home_score, away_score, ' +
  'home_team:teams!matches_home_team_id_fkey(name), away_team:teams!matches_away_team_id_fkey(name), ' +
  'round_matches!inner(round:rounds!inner(number)))';

/** Sum up a finished round for one player, or null if none of their picks has a result. */
export function buildRoundRecap(round: number, table: SixTableRow[], picks: RecapPick[], userId: string): RoundRecap | null {
  const ranked = rankRows(table);
  const mine = ranked.find((r) => r.user_id === userId);
  if (!mine) return null;

  const total = (p: RecapPick) => p.points_awarded + p.bonus_points;
  const best = picks
    .filter((p) => p.match.status === 'final' && total(p) > 0)
    .sort(
      (a, b) =>
        total(b) - total(a) || b.points_awarded - a.points_awarded || a.match.kickoff_time.localeCompare(b.match.kickoff_time),
    )[0];

  return {
    round,
    points: mine.points,
    rank: mine.rank,
    entrants: ranked.length,
    brainPoints: ranked.find((r) => r.is_brain)?.points ?? null,
    bestCall: best
      ? {
          fixture: `${shortTeamName(best.match.home_team.name)} v ${shortTeamName(best.match.away_team.name)}`,
          predicted: `${best.predicted_home_score}-${best.predicted_away_score}`,
          actual: `${best.match.home_score}-${best.match.away_score}`,
          points: total(best),
          bigCall: best.bonus_points > 0,
        }
      : null,
    waiting: picks.filter((p) => p.match.status !== 'final').length,
  };
}

/** The signed-in player's recap of last week's round, or null if there's nothing to show. */
export async function fetchRoundRecap(supabase: SupabaseClient, userId: string, now = Date.now()): Promise<RoundRecap | null> {
  const round = roundNumberAt(now) - 1;
  if (round < 1) return null;
  try {
    const [table, picksResult] = await Promise.all([
      getSixTable(round, round, null),
      supabase
        .from('predictions')
        .select(RECAP_PICK_SELECT)
        .eq('user_id', userId)
        .eq('match.round_matches.round.number', round)
        .overrideTypes<RecapPick[], { merge: false }>(),
    ]);
    if (picksResult.error) throw new Error(picksResult.error.message);
    return buildRoundRecap(round, table, picksResult.data ?? [], userId);
  } catch (error) {
    console.error('round recap failed', error);
    return null;
  }
}
