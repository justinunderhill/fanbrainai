/**
 * Cached reads of public data: fixtures, results, competitions, standings and
 * the leaderboard. These are the same for every visitor and only change when
 * the fixture sync writes, so they're cached across requests and tagged; the
 * sync route calls revalidateTag() for both tags after each run. The time-based
 * revalidate is only a fallback (e.g. prediction counts on the leaderboard
 * change on every save, which doesn't go through the server).
 *
 * Everything here uses the cookie-free public client. Per-user data (a fan's
 * own predictions, RPCs that read auth.uid()) must not go through this module.
 */
import { unstable_cache } from 'next/cache';
import { getStandings, type StandingsRow } from '@/lib/standings';
import { createPublicClient } from '@/lib/supabase/public';
import { fetchAllPages } from '@/lib/supabase/queries';
import type { SixTableRow } from '@/lib/tables';
import { CLUB_LEAGUES, competitionForLeague, type ClubLeague } from '@/lib/clubs';
import { shortTeamName } from '@/lib/utils';
import { getTeamForm as fetchTeamForm, type TeamForm } from '@/lib/team-form';
import type { Competition, MatchWithTeams, Team } from '@/lib/types';

export const MATCHES_TAG = 'matches';
export const LEADERBOARD_TAG = 'leaderboard';

const REVALIDATE_SECONDS = 300;

/**
 * unstable_cache doesn't store rejected promises, so a query that fails throws
 * inside the cached function (nothing gets cached) and the caller gets the
 * fallback for this request only. This keeps the old "empty list on error"
 * page behaviour without pinning an error result in the cache for 5 minutes.
 */
function cached<Args extends unknown[], R>(
  fn: (...args: Args) => Promise<R>,
  key: string,
  tags: string[],
  fallback: R,
): (...args: Args) => Promise<R> {
  const inner = unstable_cache(fn, [key], { tags, revalidate: REVALIDATE_SECONDS });
  return async (...args: Args) => {
    try {
      return await inner(...args);
    } catch (error) {
      console.error(`public data ${key} failed`, error);
      return fallback;
    }
  };
}

function must<T>(result: { data: T | null; error: { message: string } | null }, label: string): T {
  if (result.error) throw new Error(`${label}: ${result.error.message}`);
  return result.data as T;
}

export const getCompetitions = cached(
  async (): Promise<Competition[]> => {
    const result = await createPublicClient()
      .from('competitions')
      .select('id, code, name, season, is_active')
      .order('name');
    return must(result, 'competitions') ?? [];
  },
  'competitions',
  [MATCHES_TAG],
  [],
);

export async function getActiveCompetitions(): Promise<Competition[]> {
  return (await getCompetitions()).filter((c) => c.is_active);
}

/** Soonest scheduled matches across all competitions (home page grid). */
export const getScheduledMatches = cached(
  async (limit: number): Promise<MatchWithTeams[]> => {
    const result = await createPublicClient()
      .from('matches_with_teams')
      .select('*')
      .eq('status', 'scheduled')
      .order('kickoff_time', { ascending: true })
      .limit(limit);
    return must(result, 'scheduled matches') ?? [];
  },
  'scheduled-matches',
  [MATCHES_TAG],
  [],
);

export const getLiveMatches = cached(
  async (): Promise<MatchWithTeams[]> => {
    const result = await createPublicClient()
      .from('matches_with_teams')
      .select('*')
      .eq('status', 'live')
      .order('kickoff_time', { ascending: true });
    return must(result, 'live matches') ?? [];
  },
  'live-matches',
  [MATCHES_TAG],
  [],
);

/** Competition ids with a match in progress (array: cache values must be JSON). */
export const getLiveCompetitionIds = cached(
  async (): Promise<string[]> => {
    const result = await createPublicClient().from('matches').select('competition_id').eq('status', 'live');
    const rows = must(result, 'live competitions') ?? [];
    return [...new Set(rows.map((m: { competition_id: string }) => m.competition_id))];
  },
  'live-competition-ids',
  [MATCHES_TAG],
  [],
);

/** Scheduled, live and postponed matches for the given competitions, soonest first. */
export const getNotFinalMatches = cached(
  async (competitionIds: string[]): Promise<MatchWithTeams[]> => {
    if (competitionIds.length === 0) return [];
    const supabase = createPublicClient();
    return fetchAllPages<MatchWithTeams>((from, to) =>
      supabase
        .from('matches_with_teams')
        .select('*')
        .in('competition_id', competitionIds)
        .neq('status', 'final')
        .order('kickoff_time', { ascending: true })
        .order('id')
        .range(from, to),
    );
  },
  'not-final-matches',
  [MATCHES_TAG],
  [],
);

/** Final matches for the given competitions, most recent first. */
export const getFinalMatches = cached(
  async (competitionIds: string[]): Promise<MatchWithTeams[]> => {
    if (competitionIds.length === 0) return [];
    const supabase = createPublicClient();
    return fetchAllPages<MatchWithTeams>((from, to) =>
      supabase
        .from('matches_with_teams')
        .select('*')
        .in('competition_id', competitionIds)
        .eq('status', 'final')
        .order('kickoff_time', { ascending: false })
        .order('id')
        .range(from, to),
    );
  },
  'final-matches',
  [MATCHES_TAG],
  [],
);

export const getFinalMatchCount = cached(
  async (competitionIds: string[]): Promise<number> => {
    if (competitionIds.length === 0) return 0;
    const { count, error } = await createPublicClient()
      .from('matches')
      .select('id', { count: 'exact', head: true })
      .in('competition_id', competitionIds)
      .eq('status', 'final');
    if (error) throw new Error(`final match count: ${error.message}`);
    return count ?? 0;
  },
  'final-match-count',
  [MATCHES_TAG],
  0,
);

export const getMatch = cached(
  async (id: string): Promise<MatchWithTeams | null> => {
    const result = await createPublicClient().from('matches_with_teams').select('*').eq('id', id).maybeSingle();
    return must(result, 'match') ?? null;
  },
  'match',
  [MATCHES_TAG],
  null,
);

const EMPTY_FORM: TeamForm = { matches: [], wins: 0, draws: 0, losses: 0, goalsFor: 0, goalsAgainst: 0 };

export const getTeamForm = cached(
  async (teamId: string): Promise<TeamForm> => fetchTeamForm(createPublicClient(), teamId),
  'team-form',
  [MATCHES_TAG],
  EMPTY_FORM,
);

export const getCompetitionStandings = cached(
  async (competitionId: string): Promise<StandingsRow[]> => getStandings(createPublicClient(), competitionId),
  'standings',
  [MATCHES_TAG],
  [],
);

export type TopOfTheLog = { competition: Competition; leader: StandingsRow };

/** League leader per active competition (home page "Top of the log"). */
export const getTopOfTheLog = cached(
  async (): Promise<TopOfTheLog[]> => {
    const supabase = createPublicClient();
    const competitions = (await getCompetitions()).filter((c) => c.is_active);
    const leaders = await Promise.all(
      competitions.map(async (competition) => {
        const [leader] = await getStandings(supabase, competition.id, 1);
        return leader ? { competition, leader } : null;
      }),
    );
    return leaders.filter((row): row is TopOfTheLog => row !== null);
  },
  'top-of-the-log',
  [MATCHES_TAG],
  [],
);

/**
 * The active competition that hasn't played a match yet (no live/final rows)
 * with the soonest scheduled kickoff, for the home page countdown. Purely
 * derived from synced fixtures, so it needs no manually-maintained date and
 * disappears once that competition's first match kicks off. Returns the
 * kickoff instant; the page turns it into "days until" per request.
 */
export const getUpcomingCompetitionKickoff = cached(
  async (): Promise<{ competitionName: string; kickoffTime: string } | null> => {
    const supabase = createPublicClient();
    const competitions = (await getCompetitions()).filter((c) => c.is_active);
    const candidates = await Promise.all(
      competitions.map(async (competition) => {
        const [started, earliest] = await Promise.all([
          supabase
            .from('matches')
            .select('id', { count: 'exact', head: true })
            .eq('competition_id', competition.id)
            .in('status', ['live', 'final']),
          supabase
            .from('matches')
            .select('kickoff_time')
            .eq('competition_id', competition.id)
            .eq('status', 'scheduled')
            .order('kickoff_time', { ascending: true })
            .limit(1)
            .maybeSingle(),
        ]);
        if (started.error) throw new Error(`countdown started: ${started.error.message}`);
        if (earliest.error) throw new Error(`countdown earliest: ${earliest.error.message}`);
        if ((started.count ?? 0) > 0 || !earliest.data) return null;
        return { competitionName: competition.name, kickoffTime: earliest.data.kickoff_time as string };
      }),
    );
    return (
      candidates
        .filter((c): c is { competitionName: string; kickoffTime: string } => c !== null)
        .sort((a, b) => new Date(a.kickoffTime).getTime() - new Date(b.kickoffTime).getTime())[0] ?? null
    );
  },
  'upcoming-competition-kickoff',
  [MATCHES_TAG],
  null,
);

export type LeaderboardRow = {
  user_id: string;
  display_name: string | null;
  total_points: number;
  correct_outcomes: number;
  exact_scores: number;
  total_predictions: number;
};

/**
 * Full fan standings for a competition (null = all active competitions),
 * highest points first. Public by design: display names and aggregates only.
 */
export const getLeaderboard = cached(
  async (competitionId: string | null): Promise<LeaderboardRow[]> => {
    const supabase = createPublicClient();
    return fetchAllPages<LeaderboardRow>((from, to) =>
      supabase
        .rpc('leaderboard', { p_competition_id: competitionId })
        .select('*')
        .order('total_points', { ascending: false })
        .order('user_id')
        .range(from, to),
    );
  },
  'leaderboard',
  [LEADERBOARD_TAG],
  [],
);

/**
 * Weekly Six table for rounds p_from..p_to (one round, or the season so far),
 * optionally only counting matches that kicked off before `before`.
 */
export const getSixTable = cached(
  async (from: number, to: number, before: string | null): Promise<SixTableRow[]> => {
    const supabase = createPublicClient();
    const { data, error } = await supabase.rpc('six_table', { p_from: from, p_to: to, p_before: before });
    if (error) throw new Error(`six_table: ${error.message}`);
    return (data ?? []) as SixTableRow[];
  },
  'six-table',
  [LEADERBOARD_TAG, MATCHES_TAG],
  [],
);

export type RoundSummary = {
  number: number;
  startsAt: string;
  endsAt: string;
  /** Kickoff of the most recent finished Weekly Six match in this round, if any. */
  lastResultAt: string | null;
};

/** Every round that has started or is about to, with when its latest result came in. */
export const getRounds = cached(
  async (): Promise<RoundSummary[]> => {
    const supabase = createPublicClient();
    const { data, error } = await supabase
      .from('rounds')
      .select('number, starts_at, ends_at, round_matches(match:matches(status, kickoff_time))')
      .order('number');
    if (error) throw new Error(`rounds: ${error.message}`);
    type Row = { number: number; starts_at: string; ends_at: string; round_matches: { match: { status: string; kickoff_time: string } | null }[] };
    return ((data ?? []) as unknown as Row[]).map((r) => {
      const finals = r.round_matches
        .map((rm) => rm.match)
        .filter((m): m is { status: string; kickoff_time: string } => Boolean(m && m.status === 'final'))
        .map((m) => m.kickoff_time)
        .sort();
      return { number: r.number, startsAt: r.starts_at, endsAt: r.ends_at, lastResultAt: finals.at(-1) ?? null };
    });
  },
  'rounds',
  [MATCHES_TAG],
  [],
);

export type LeagueClubs = { league: ClubLeague; label: string; teams: Team[] };

/** Clubs a player can pick, per league: every team with a fixture in that league's active season. */
export const getLeagueClubs = cached(
  async (): Promise<LeagueClubs[]> => {
    const supabase = createPublicClient();
    const competitions = await getCompetitions();
    const out: LeagueClubs[] = [];
    for (const l of CLUB_LEAGUES) {
      const competition = competitionForLeague(competitions, l.league);
      if (!competition) continue;
      const fixtures = await fetchAllPages<{ home_team_id: string; away_team_id: string }>((from, to) =>
        supabase
          .from('matches')
          .select('home_team_id, away_team_id')
          .eq('competition_id', competition.id)
          .order('id')
          .range(from, to),
      );
      const ids = [...new Set(fixtures.flatMap((f) => [f.home_team_id, f.away_team_id]))];
      if (ids.length === 0) continue;
      const result = await supabase
        .from('teams')
        .select('id, name, country_code, group_name, emoji_flag, crest_url, is_national_team')
        .in('id', ids);
      const teams = (must(result, 'teams') ?? []) as Team[];
      teams.sort((a, b) => shortTeamName(a.name).localeCompare(shortTeamName(b.name)));
      out.push({ league: l.league, label: l.label, teams });
    }
    return out;
  },
  'league-clubs',
  [MATCHES_TAG],
  [],
);

