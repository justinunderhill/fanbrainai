import type { SupabaseClient } from '@supabase/supabase-js';
import { generateJson } from '@/lib/ai/openai';
import { BRAIN_QUIPS_SCHEMA, buildBrainQuipsPrompt } from '@/lib/ai/prompts';
import { scorePrediction, winnerSide } from '@/lib/scoring';
import { getStandings } from '@/lib/standings';
import { chunk, fetchAllPages } from '@/lib/supabase/queries';
import { roundNumberAt } from '@/lib/rounds';

/**
 * The Brain: FanBrain's own player in the Weekly Six. Its scores come from a
 * small, explainable stats model over the league tables we already store
 * (goals scored and conceded per game, plus home advantage). The AI never
 * chooses a score; it only writes a one-line quip about the pick. The Brain's
 * picks are scored by the same scorePrediction as everyone else's.
 */

export type TeamStats = { played: number; goalsFor: number; goalsAgainst: number };

/** Games of league-average form mixed into each team's numbers, so early-season tables don't swing wildly. */
const PRIOR_GAMES = 5;
const HOME_EDGE = 1.12;
const AWAY_EDGE = 0.9;
const MAX_GOALS = 7;
/** The Brain locks a round's picks this long before the round's first kickoff. */
export const BRAIN_LEAD_MS = 3 * 60 * 60_000;

function poisson(k: number, lambda: number) {
  let p = Math.exp(-lambda);
  for (let i = 1; i <= k; i++) p *= lambda / i;
  return p;
}

/** Expected goals for each side from attack and defence rates relative to the league average. */
export function expectedGoals(home: TeamStats, away: TeamStats, leagueAvg: number) {
  const avg = leagueAvg > 0 ? leagueAvg : 1.35;
  const rate = (goals: number, played: number) => (goals + avg * PRIOR_GAMES) / (played + PRIOR_GAMES) / avg;
  const homeAttack = rate(home.goalsFor, home.played);
  const homeDefence = rate(home.goalsAgainst, home.played);
  const awayAttack = rate(away.goalsFor, away.played);
  const awayDefence = rate(away.goalsAgainst, away.played);
  return {
    home: avg * homeAttack * awayDefence * HOME_EDGE,
    away: avg * awayAttack * homeDefence * AWAY_EDGE,
  };
}

/**
 * The Brain's call: first the most likely result (home win, draw or away win),
 * then the most likely scoreline with that result. Choosing the result first
 * stops it calling 1-1 every time a favourite plays. `confidence` is the
 * chance of that result, which decides its Big Call.
 */
export function brainPrediction(home: TeamStats, away: TeamStats, leagueAvg: number) {
  const xg = expectedGoals(home, away, leagueAvg);
  const outcomes = { HOME: 0, DRAW: 0, AWAY: 0 };
  const best = { HOME: { p: -1, h: 1, a: 0 }, DRAW: { p: -1, h: 1, a: 1 }, AWAY: { p: -1, h: 0, a: 1 } };
  for (let h = 0; h <= MAX_GOALS; h++) {
    for (let a = 0; a <= MAX_GOALS; a++) {
      const p = poisson(h, xg.home) * poisson(a, xg.away);
      const o = h > a ? 'HOME' : h < a ? 'AWAY' : 'DRAW';
      outcomes[o] += p;
      if (p > best[o].p) best[o] = { p, h, a };
    }
  }
  const outcome = (Object.keys(outcomes) as (keyof typeof outcomes)[]).reduce((x, y) => (outcomes[y] > outcomes[x] ? y : x));
  return { home: best[outcome].h, away: best[outcome].a, confidence: outcomes[outcome], xg };
}

type RoundMatchRow = {
  match_id: string;
  match: {
    id: string;
    kickoff_time: string;
    status: string;
    is_knockout: boolean;
    competition_id: string;
    home_team_id: string;
    away_team_id: string;
    home_team: { name: string };
    away_team: { name: string };
  };
};

type QuipInput = { index: number; home: string; away: string; pick: string; homeLine: string; awayLine: string; bigCall: boolean };

function isQuips(value: unknown): value is { quips: { index: number; quip: string }[] } {
  return (
    typeof value === 'object' &&
    value !== null &&
    Array.isArray((value as { quips?: unknown }).quips) &&
    (value as { quips: unknown[] }).quips.every(
      (q) => typeof q === 'object' && q !== null && typeof (q as { index?: unknown }).index === 'number' && typeof (q as { quip?: unknown }).quip === 'string',
    )
  );
}

async function writeQuips(inputs: QuipInput[]): Promise<Map<number, string>> {
  const quips = new Map<number, string>();
  if (inputs.length === 0 || !process.env.OPENAI_API_KEY) return quips;
  try {
    const result = await generateJson(buildBrainQuipsPrompt(inputs), 'brain_quips', BRAIN_QUIPS_SCHEMA);
    if (isQuips(result)) {
      for (const q of result.quips) {
        const text = q.quip.trim();
        if (text && text.length <= 160) quips.set(q.index, text);
      }
    }
  } catch (error) {
    // Quips are decoration: a failed call leaves them empty, the picks still stand.
    console.error('brain quips failed', error);
  }
  return quips;
}

/**
 * Lock the Brain's picks for the current and next round once the round's
 * first kickoff is under BRAIN_LEAD_MS away. Matches added to a round after
 * that (top-ups) get a pick too, but the Big Call never moves. Run by the
 * fixture sync after ensureRounds.
 */
export async function ensureBrainPicks(supabase: SupabaseClient, now = Date.now()): Promise<Record<number, number>> {
  const current = roundNumberAt(now);
  const { data: rounds, error } = await supabase
    .from('rounds')
    .select('id, number, brain_locked_at')
    .in('number', [current, current + 1]);
  if (error) throw new Error(`rounds lookup: ${error.message}`);

  const made: Record<number, number> = {};
  const tables = new Map<string, { stats: Map<string, TeamStats & { pos: number }>; avg: number; size: number }>();
  async function tableFor(competitionId: string) {
    if (!tables.has(competitionId)) {
      const rows = await getStandings(supabase, competitionId);
      const stats = new Map<string, TeamStats & { pos: number }>();
      let goals = 0;
      let games = 0;
      rows.forEach((r, i) => {
        stats.set(r.team.id, { played: r.played, goalsFor: r.goals_for, goalsAgainst: r.goals_against, pos: i + 1 });
        goals += r.goals_for;
        games += r.played;
      });
      tables.set(competitionId, { stats, avg: games > 0 ? goals / games : 1.35, size: rows.length });
    }
    return tables.get(competitionId)!;
  }

  for (const round of rounds ?? []) {
    const { data: rows, error: rmErr } = await supabase
      .from('round_matches')
      .select(
        'match_id, match:matches!inner(id, kickoff_time, status, is_knockout, competition_id, home_team_id, away_team_id, ' +
          'home_team:teams!matches_home_team_id_fkey(name), away_team:teams!matches_away_team_id_fkey(name))',
      )
      .eq('round_id', round.id)
      .overrideTypes<RoundMatchRow[], { merge: false }>();
    if (rmErr) throw new Error(`round matches lookup: ${rmErr.message}`);
    if (!rows?.length) continue;

    const firstKickoff = Math.min(...rows.map((r) => Date.parse(r.match.kickoff_time)));
    if (!round.brain_locked_at && now < firstKickoff - BRAIN_LEAD_MS) continue;

    const { data: existing, error: exErr } = await supabase.from('brain_picks').select('match_id').eq('round_id', round.id);
    if (exErr) throw new Error(`brain picks lookup: ${exErr.message}`);
    const have = new Set((existing ?? []).map((e) => e.match_id));
    const todo = rows.filter((r) => !have.has(r.match_id) && Date.parse(r.match.kickoff_time) > now && r.match.status === 'scheduled');
    if (todo.length === 0) {
      if (!round.brain_locked_at && have.size > 0) {
        await supabase.from('rounds').update({ brain_locked_at: new Date(now).toISOString() }).eq('id', round.id);
      }
      continue;
    }

    const picks: {
      row: RoundMatchRow;
      call: ReturnType<typeof brainPrediction>;
      winner: string | null;
      homeLine: string;
      awayLine: string;
    }[] = [];
    for (const r of todo) {
      const table = await tableFor(r.match.competition_id);
      const blank = { played: 0, goalsFor: 0, goalsAgainst: 0, pos: 0 };
      const home = table.stats.get(r.match.home_team_id) ?? blank;
      const away = table.stats.get(r.match.away_team_id) ?? blank;
      const call = brainPrediction(home, away, table.avg);
      const level = call.home === call.away;
      const line = (s: typeof home) =>
        s.played > 0
          ? `${s.pos} of ${table.size} in the table, ${s.goalsFor} scored and ${s.goalsAgainst} conceded in ${s.played} games`
          : 'no league games in our data yet';
      picks.push({
        row: r,
        call,
        winner: r.match.is_knockout && level ? (call.xg.home >= call.xg.away ? r.match.home_team_id : r.match.away_team_id) : null,
        homeLine: line(home),
        awayLine: line(away),
      });
    }

    // The Big Call goes on its most confident pick, once per round.
    const bigCallIndex = have.size === 0 ? picks.reduce((best, p, i) => (p.call.confidence > picks[best].call.confidence ? i : best), 0) : -1;

    const quips = await writeQuips(
      picks.map((p, i) => ({
        index: i,
        home: p.row.match.home_team.name,
        away: p.row.match.away_team.name,
        pick: `${p.call.home}-${p.call.away}`,
        homeLine: p.homeLine,
        awayLine: p.awayLine,
        bigCall: i === bigCallIndex,
      })),
    );

    const { error: insErr } = await supabase.from('brain_picks').insert(
      picks.map((p, i) => ({
        round_id: round.id,
        match_id: p.row.match_id,
        predicted_home_score: p.call.home,
        predicted_away_score: p.call.away,
        predicted_winner_team_id: p.winner,
        is_big_call: i === bigCallIndex,
        quip: quips.get(i) ?? null,
      })),
    );
    if (insErr) throw new Error(`brain picks insert: ${insErr.message}`);
    if (!round.brain_locked_at) {
      await supabase.from('rounds').update({ brain_locked_at: new Date(now).toISOString() }).eq('id', round.id);
    }
    made[round.number] = picks.length;
  }
  return made;
}

type BrainSettleRow = {
  round_id: string;
  match_id: string;
  predicted_home_score: number;
  predicted_away_score: number;
  predicted_winner_team_id: string | null;
  is_big_call: boolean;
  points_awarded: number;
  bonus_points: number;
};

type FinalMatch = {
  id: string;
  home_score: number;
  away_score: number;
  winner_team_id: string | null;
  home_team_id: string;
  away_team_id: string;
  kickoff_time: string;
};

/**
 * Score the Brain's picks on final matches, exactly as players' picks are
 * scored. brain_picks links to matches through round_matches, not directly,
 * so the picks and their matches are read in two queries.
 */
export async function settleBrainPicks(supabase: SupabaseClient): Promise<number> {
  const picks = await fetchAllPages<BrainSettleRow>((from, to) =>
    supabase
      .from('brain_picks')
      .select(
        'round_id, match_id, predicted_home_score, predicted_away_score, predicted_winner_team_id, is_big_call, points_awarded, bonus_points',
      )
      .order('round_id')
      .order('match_id')
      .range(from, to),
  );
  if (picks.length === 0) return 0;

  const finals = new Map<string, FinalMatch>();
  for (const ids of chunk([...new Set(picks.map((p) => p.match_id))])) {
    const { data, error } = await supabase
      .from('matches')
      .select('id, home_score, away_score, winner_team_id, home_team_id, away_team_id, kickoff_time')
      .in('id', ids)
      .eq('status', 'final')
      .not('home_score', 'is', null)
      .not('away_score', 'is', null);
    if (error) throw new Error(`brain matches lookup: ${error.message}`);
    for (const m of (data ?? []) as FinalMatch[]) finals.set(m.id, m);
  }

  const changed = picks.flatMap((row) => {
    const match = finals.get(row.match_id);
    if (!match) return [];
    const points = scorePrediction({
      kickoffTime: match.kickoff_time,
      predictedHomeScore: row.predicted_home_score,
      predictedAwayScore: row.predicted_away_score,
      actualHomeScore: match.home_score,
      actualAwayScore: match.away_score,
      actualWinnerSide: winnerSide(match.winner_team_id, match.home_team_id, match.away_team_id),
      predictedWinnerSide: winnerSide(row.predicted_winner_team_id, match.home_team_id, match.away_team_id),
    });
    const bonus = row.is_big_call ? points : 0;
    return points !== row.points_awarded || bonus !== row.bonus_points ? [{ ...row, points, bonus }] : [];
  });

  for (const row of changed) {
    const { error } = await supabase
      .from('brain_picks')
      .update({ points_awarded: row.points, bonus_points: row.bonus })
      .eq('round_id', row.round_id)
      .eq('match_id', row.match_id);
    if (error) throw new Error(`brain points update: ${error.message}`);
  }
  return changed.length;
}
