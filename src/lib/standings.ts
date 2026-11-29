import type { SupabaseClient } from '@supabase/supabase-js';
import type { Team } from '@/lib/types';

export type StandingsRow = {
  team: Team;
  played: number;
  won: number;
  drawn: number;
  lost: number;
  goals_for: number;
  goals_against: number;
  goal_diff: number;
  points: number;
};

/**
 * League table ("log") for one competition, computed in Postgres by the
 * competition_standings() function (migration 0010) from matches we already
 * store — no provider call, and no shipping every match row to the server.
 * Every team with a fixture appears (0-played rows included), sorted by
 * points, goal difference, goals scored, then name. Doesn't model point
 * deductions — fine for "who's currently top", not an official records source.
 */
export async function getStandings(
  supabase: SupabaseClient,
  competitionId: string,
  limit?: number,
): Promise<StandingsRow[]> {
  let query = supabase.rpc('competition_standings', { p_competition_id: competitionId });
  if (limit) query = query.limit(limit);
  const { data, error } = await query;
  if (error) throw new Error(`competition_standings: ${error.message}`);
  return (data ?? []) as StandingsRow[];
}
