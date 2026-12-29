import { revalidateTag } from 'next/cache';
import { NextResponse } from 'next/server';
import type { SupabaseClient } from '@supabase/supabase-js';
import { LEADERBOARD_TAG, MATCHES_TAG } from '@/lib/data/public';
import { createAdminClient } from '@/lib/supabase/admin';
import { chunk, fetchAllPages } from '@/lib/supabase/queries';
import { buildUpserts } from '@/lib/fixtures/football-data';
import { buildApiFootballUpserts } from '@/lib/fixtures/api-football';
import type { AdapterResult, CompetitionRef, MatchRow, TeamRow } from '@/lib/fixtures/types';
import { scorePrediction, winnerSide } from '@/lib/scoring';
import { ensureRounds } from '@/lib/rounds';
import { ensureBrainPicks, settleBrainPicks } from '@/lib/brain';
import { sendResultNotifications } from '@/lib/notifications/send-result-notifications';
import { sendRoundRecaps } from '@/lib/notifications/send-round-recaps';
import { sendPredictionReminders } from '@/lib/notifications/send-prediction-reminders';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/**
 * Syncs fixtures + results for every active competition, each through its own
 * provider adapter (football-data.org or API-Football, per competitions.provider),
 * then settles points for any newly-final matches. Idempotent — safe to run
 * on a schedule. One competition's fetch failing doesn't stop the others.
 *
 * Auth: `Authorization: Bearer <CRON_SECRET>` (Vercel Cron) or `x-cron-secret`.
 * One-time cleanup of the old placeholder seed data: append `?purgeSeed=1`.
 *
 * Handles GET and POST: Vercel Cron triggers endpoints with GET, while manual
 * runs use POST. Both require the secret, so exposing GET is safe.
 */
export async function GET(request: Request) {
  return run(request);
}

export async function POST(request: Request) {
  return run(request);
}

async function run(request: Request) {
  const secret = process.env.CRON_SECRET;
  const bearer = request.headers.get('authorization');
  const headerSecret = request.headers.get('x-cron-secret');
  const authorized = Boolean(secret) && (headerSecret === secret || bearer === `Bearer ${secret}`);
  if (!authorized) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const supabase = createAdminClient();
  const purgeSeed = new URL(request.url).searchParams.get('purgeSeed') === '1';

  const { data: activeCompetitions, error: competitionsErr } = await supabase
    .from('competitions')
    .select('id, provider, provider_code, season, type')
    .eq('is_active', true);
  if (competitionsErr) {
    return NextResponse.json({ error: `competitions lookup: ${competitionsErr.message}` }, { status: 500 });
  }
  if (!activeCompetitions?.length) {
    return NextResponse.json({ error: 'No active competitions configured' }, { status: 503 });
  }

  // Fetch every active competition independently — one
  // competition's provider hiccup (rate limit, transient 5xx) shouldn't stop
  // the rest of the sync.
  const teams: TeamRow[] = [];
  const matches: MatchRow[] = [];
  const competitionResults: Record<string, { teams: number; matches: number } | { error: string }> = {};
  for (const competition of activeCompetitions ?? []) {
    try {
      const result = await fetchCompetition(competition.provider, {
        id: competition.id,
        providerCode: competition.provider_code,
        season: competition.season,
        type: competition.type === 'national' ? 'national' : 'club',
      });
      teams.push(...result.teams);
      matches.push(...result.matches);
      competitionResults[competition.provider_code] = { teams: result.teams.length, matches: result.matches.length };
    } catch (error) {
      competitionResults[competition.provider_code] = {
        error: error instanceof Error ? error.message : 'Fixture fetch failed',
      };
    }
  }

  // A club can belong to more than one active competition (for example,
  // Arsenal appears in both the Premier League and Champions League feeds).
  // PostgreSQL rejects a single ON CONFLICT statement when the same id occurs
  // more than once, so collapse provider rows by their stable team id before
  // sending the bulk upsert.
  const uniqueTeams = Array.from(new Map(teams.map((team) => [team.id, team])).values());

  // One-time removal of the placeholder seed data (and any test predictions on
  // those fake matches, via cascade). Real rows use different ids, so this never
  // touches imported data.
  let purgedMatches = 0;
  let purgedTeams = 0;
  if (purgeSeed) {
    const { count: mCount } = await supabase
      .from('matches')
      .delete({ count: 'exact' })
      .like('external_match_id', 'seed-%');
    // Seed team ids are 00000000-…-0000000000NN. LIKE doesn't work on a uuid
    // column via PostgREST, so match them with a uuid range instead.
    const { count: tCount } = await supabase
      .from('teams')
      .delete({ count: 'exact' })
      .gte('id', '00000000-0000-0000-0000-000000000001')
      .lte('id', '00000000-0000-0000-0000-0000000000ff');
    purgedMatches = mCount ?? 0;
    purgedTeams = tCount ?? 0;
  }

  const { error: teamErr } = await supabase.from('teams').upsert(uniqueTeams, { onConflict: 'id' });
  if (teamErr) {
    return NextResponse.json({ error: `teams upsert: ${teamErr.message}` }, { status: 500 });
  }

  // Results only ever move forward. Guard against a stale upstream read (or a
  // transient API blip) silently downgrading an already-final match back to
  // 'scheduled' and wiping its settled score — that's what made played matches
  // appear "un-played". Any incoming row that would demote a match we've already
  // marked final is dropped; the rest upsert normally.
  let settled: { external_match_id: string }[];
  try {
    settled = await fetchAllPages<{ external_match_id: string }>((from, to) =>
      supabase.from('matches').select('external_match_id').eq('status', 'final').order('id').range(from, to),
    );
  } catch (error) {
    return NextResponse.json({ error: `final matches lookup: ${(error as Error).message}` }, { status: 500 });
  }
  const lockedFinal = new Set(settled.map((m) => m.external_match_id));
  const matchesToWrite = matches.filter(
    (m) => !(lockedFinal.has(m.external_match_id) && m.status !== 'final'),
  );
  const skippedDowngrades = matches.length - matchesToWrite.length;

  const { error: matchErr } = await supabase
    .from('matches')
    .upsert(matchesToWrite, { onConflict: 'external_match_id' });
  if (matchErr) {
    return NextResponse.json({ error: `matches upsert: ${matchErr.message}` }, { status: 500 });
  }

  // Fixtures and results are written: expire the cached public match reads
  // (lists, match pages, standings) so the next visit sees this run.
  revalidateTag(MATCHES_TAG, { expire: 0 });

  // Create the current and next Weekly Six round and fill any empty slots.
  // Wrapped so a round problem can never fail the fixture sync itself.
  let roundsFilled: Record<number, number> | { error: string } = {};
  try {
    roundsFilled = await ensureRounds(supabase);
  } catch (error) {
    console.error('ensureRounds failed', error);
    roundsFilled = { error: (error as Error).message };
  }

  // Lock the Brain's picks for rounds starting within three hours.
  let brainPicksMade: Record<number, number> | { error: string } = {};
  try {
    brainPicksMade = await ensureBrainPicks(supabase);
  } catch (error) {
    console.error('ensureBrainPicks failed', error);
    brainPicksMade = { error: (error as Error).message };
  }

  // Settle points for every prediction on a final match with a known score.
  let settlement: { finalPredictions: number; scored: number };
  try {
    settlement = await settlePredictions(supabase);
  } catch (error) {
    return NextResponse.json({ error: `settle: ${(error as Error).message}` }, { status: 500 });
  }

  // The Brain's picks are scored by the same rules. Wrapped so a problem here
  // never blocks players' points or notifications.
  let brainScored: number | { error: string } = 0;
  try {
    brainScored = await settleBrainPicks(supabase);
  } catch (error) {
    console.error('settleBrainPicks failed', error);
    brainScored = { error: (error as Error).message };
  }

  // Points may have moved: expire the cached leaderboard too.
  revalidateTag(LEADERBOARD_TAG, { expire: 0 });

  // Notify users whose predicted matches just went final. Wrapped so a push
  // delivery problem can never fail the sync that already settled the points.
  let notifications = { usersNotified: 0, predictionsMarked: 0, deadSubscriptions: 0 };
  try {
    notifications = await sendResultNotifications(supabase);
  } catch (error) {
    console.error('sendResultNotifications failed', error);
  }

  // Nudge opted-in users about matches kicking off soon that they haven't
  // predicted. Wrapped so a reminder delivery problem can never fail the sync.
  let reminders = { usersNotified: 0, remindersMarked: 0, deadSubscriptions: 0 };
  try {
    reminders = await sendPredictionReminders(supabase);
  } catch (error) {
    console.error('sendPredictionReminders failed', error);
  }

  // Monday morning: last week's Weekly Six recap, or a comeback message.
  // Wrapped so a delivery problem can never fail the sync.
  let roundRecaps = { usersNotified: 0, deadSubscriptions: 0 };
  try {
    roundRecaps = await sendRoundRecaps(supabase);
  } catch (error) {
    console.error('sendRoundRecaps failed', error);
  }

  const hasProviderErrors = Object.values(competitionResults).some((result) => 'error' in result);
  return NextResponse.json({
    competitions: competitionResults,
    teamsUpserted: uniqueTeams.length,
    matchesUpserted: matchesToWrite.length,
    skippedDowngrades,
    finalPredictions: settlement.finalPredictions,
    predictionsScored: settlement.scored,
    roundsFilled,
    brainPicksMade,
    brainScored,
    notifications,
    reminders,
    roundRecaps,
    ...(purgeSeed ? { purgedSeedMatches: purgedMatches, purgedSeedTeams: purgedTeams } : {}),
  }, { status: hasProviderErrors ? 502 : 200 });
}

/**
 * Route one competition to its provider's adapter. Each provider's key is
 * checked here, per competition, so a missing key fails only that provider's
 * competitions instead of the whole sync.
 */
async function fetchCompetition(provider: string, competition: CompetitionRef): Promise<AdapterResult> {
  if (provider === 'football-data') {
    const token = process.env.FOOTBALL_DATA_API_TOKEN;
    if (!token) throw new Error('Missing FOOTBALL_DATA_API_TOKEN');
    return buildUpserts(token, competition);
  }
  if (provider === 'api-football') {
    const key = process.env.API_FOOTBALL_KEY;
    if (!key) throw new Error('Missing API_FOOTBALL_KEY');
    return buildApiFootballUpserts(key, competition);
  }
  throw new Error(`Unknown provider: ${provider}`);
}

type SettleRow = {
  id: string;
  user_id: string;
  match_id: string;
  points_awarded: number;
  bonus_points: number;
  predicted_home_score: number;
  predicted_away_score: number;
  predicted_winner_team_id: string | null;
  match: {
    home_score: number;
    away_score: number;
    winner_team_id: string | null;
    home_team_id: string;
    away_team_id: string;
    kickoff_time: string;
  };
};

/**
 * Re-scores every prediction on a final match and writes only the ones whose
 * points changed. Re-scoring everything (not just newly-final matches) keeps
 * provider score corrections flowing through. It used to issue one predictions
 * query per final match on every run; now it's one paged join plus one update
 * per (points value, chunk of ids) — normally zero updates.
 */
async function settlePredictions(supabase: SupabaseClient): Promise<{ finalPredictions: number; scored: number }> {
  const rows = await fetchAllPages<SettleRow>((from, to) =>
    supabase
      .from('predictions')
      .select(
        'id, user_id, match_id, points_awarded, bonus_points, predicted_home_score, predicted_away_score, predicted_winner_team_id, ' +
          'match:matches!inner(home_score, away_score, winner_team_id, home_team_id, away_team_id, kickoff_time)',
      )
      .eq('match.status', 'final')
      .not('match.home_score', 'is', null)
      .not('match.away_score', 'is', null)
      .order('id')
      .range(from, to)
      .overrideTypes<SettleRow[], { merge: false }>(),
  );

  // A Big Call doubles that pick: the extra points go to bonus_points so
  // points_awarded keeps meaning "base points" for badges and counts.
  const bigCalls = await fetchAllPages<{ user_id: string; match_id: string }>((from, to) =>
    supabase.from('big_calls').select('user_id, match_id').order('user_id').order('round_id').range(from, to),
  );
  const bigCallKeys = new Set(bigCalls.map((b) => `${b.user_id}:${b.match_id}`));

  const idsByPoints = new Map<string, string[]>();
  for (const row of rows) {
    const { match } = row;
    const points = scorePrediction({
      kickoffTime: match.kickoff_time,
      predictedHomeScore: row.predicted_home_score,
      predictedAwayScore: row.predicted_away_score,
      actualHomeScore: match.home_score,
      actualAwayScore: match.away_score,
      actualWinnerSide: winnerSide(match.winner_team_id, match.home_team_id, match.away_team_id),
      predictedWinnerSide: winnerSide(row.predicted_winner_team_id, match.home_team_id, match.away_team_id),
    });
    const bonus = bigCallKeys.has(`${row.user_id}:${row.match_id}`) ? points : 0;
    if (points !== row.points_awarded || bonus !== row.bonus_points) {
      const key = `${points}:${bonus}`;
      const ids = idsByPoints.get(key) ?? [];
      ids.push(row.id);
      idsByPoints.set(key, ids);
    }
  }

  let scored = 0;
  for (const [key, ids] of idsByPoints) {
    const [points, bonus] = key.split(':').map(Number);
    for (const batch of chunk(ids)) {
      const { error } = await supabase
        .from('predictions')
        .update({ points_awarded: points, bonus_points: bonus })
        .in('id', batch);
      if (error) throw new Error(`points update: ${error.message}`);
      scored += batch.length;
    }
  }

  return { finalPredictions: rows.length, scored };
}
