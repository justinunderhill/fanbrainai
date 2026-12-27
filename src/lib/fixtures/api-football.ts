/**
 * API-Football (api-sports.io) adapter. Fetches teams + fixtures for one
 * league/season (identified by API-Football's numeric league id, e.g. 288 for
 * the South African Premiership) and normalizes them into the same row shapes
 * as the football-data adapter. Idempotent: team ids are UUID v5 of the
 * provider id, and matches upsert by `external_match_id` (`af-<fixture id>`).
 *
 * Costs two requests per competition per sync. Pro allows 7,500 a day and 300 a
 * minute; going over the daily quota suspends the key until 00:00 UTC.
 *
 * Server-only. Never import into client components (uses the API key).
 */
import { flagFromIso2, uuidv5, type AdapterResult, type CompetitionRef, type MatchRow, type MatchStatus, type TeamRow } from './types';

const API_BASE = 'https://v3.football.api-sports.io';

/** API-Football country names -> ISO 3166-1 alpha-2, for the club flag fallback. */
const ISO2_BY_COUNTRY: Record<string, string> = {
  'South-Africa': 'ZA',
};

export function apiFootballTeamUuid(teamId: number): string {
  return uuidv5(`api-football:team:${teamId}`);
}

/** API-Football `fixture.status.short` -> our `match_status` enum. */
export function mapApiFootballStatus(short: string): MatchStatus {
  switch (short) {
    case '1H':
    case 'HT':
    case '2H':
    case 'ET':
    case 'BT':
    case 'P':
    case 'SUSP':
    case 'INT':
    case 'LIVE':
      return 'live';
    case 'FT':
    case 'AET':
    case 'PEN':
    case 'AWD':
    case 'WO':
      return 'final';
    case 'PST':
    case 'CANC':
    case 'ABD':
      return 'postponed';
    default:
      return 'scheduled'; // NS, TBD
  }
}

type RawTeam = { team: { id: number; name: string; code: string | null; country: string | null; logo: string | null } };
type RawFixture = {
  fixture: { id: number; date: string; status: { short: string }; venue: { name: string | null } | null };
  league: { round: string };
  teams: {
    home: { id: number | null; winner: boolean | null };
    away: { id: number | null; winner: boolean | null };
  };
  goals: { home: number | null; away: number | null };
};

/**
 * Short code for a team: the provider's own code when it has one, else three
 * letters derived from the name. Several PSL clubs come with no code (TS Galaxy,
 * Richards Bay, ...), and the derived code must not repeat one already in use.
 */
export function shortCode(name: string, providerCode: string | null, taken: Set<string>): string {
  if (providerCode) return providerCode.toUpperCase();
  const words = name.toUpperCase().replace(/[^A-Z ]/g, '').split(/\s+/).filter(Boolean);
  const letters = words.join('');
  const candidates = [
    letters.slice(0, 3),
    (words.map((w) => w[0]).join('') + letters).slice(0, 3),
    letters.slice(0, 2) + letters.slice(-1),
  ];
  return candidates.find((c) => c.length === 3 && !taken.has(c)) ?? letters.slice(0, 3);
}

/** "Regular Season - 14" -> "Matchday 14". */
function stageLabel(round: string): string {
  const matchday = round.match(/(\d+)\s*$/);
  return matchday ? `Matchday ${matchday[1]}` : round;
}

async function fetchJson(path: string, key: string) {
  // `no-store` for the same reason as the football-data adapter: a cached
  // upstream read would feed stale results into the sync.
  const res = await fetch(`${API_BASE}${path}`, { headers: { 'x-apisports-key': key }, cache: 'no-store' });
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new Error(`api-football ${path} -> HTTP ${res.status} ${body.slice(0, 200)}`);
  }
  const json = await res.json();
  // API-Football reports plan, quota and parameter problems as HTTP 200 with a
  // non-empty `errors` field (an array or an object). Treat that as a failure so
  // an expired plan or a spent quota shows up as a sync error, not empty data.
  const errors = json.errors;
  const hasErrors = Array.isArray(errors) ? errors.length > 0 : errors && Object.keys(errors).length > 0;
  if (hasErrors) {
    throw new Error(`api-football ${path} -> ${JSON.stringify(errors).slice(0, 200)}`);
  }
  return json;
}

/** Fetch + normalize one league/season into upsert-ready team and match rows. */
export async function buildApiFootballUpserts(key: string, competition: CompetitionRef): Promise<AdapterResult> {
  const query = `league=${encodeURIComponent(competition.providerCode)}&season=${encodeURIComponent(competition.season)}`;
  const [teamsData, fixturesData] = await Promise.all([
    fetchJson(`/teams?${query}`, key),
    fetchJson(`/fixtures?${query}`, key),
  ]);

  const rawTeams: RawTeam[] = teamsData.response ?? [];
  const rawFixtures: RawFixture[] = fixturesData.response ?? [];

  const taken = new Set(rawTeams.map((t) => t.team.code?.toUpperCase()).filter((c): c is string => Boolean(c)));
  const teams: TeamRow[] = rawTeams.map(({ team }) => {
    const code = shortCode(team.name, team.code, taken);
    taken.add(code);
    const iso2 = team.country ? ISO2_BY_COUNTRY[team.country] : undefined;
    return {
      id: apiFootballTeamUuid(team.id),
      name: team.name,
      country_code: code,
      group_name: null,
      emoji_flag: iso2 ? flagFromIso2(iso2) : '',
      crest_url: team.logo ?? null,
      is_national_team: competition.type === 'national',
    };
  });

  const matches: MatchRow[] = [];
  for (const f of rawFixtures) {
    // League fixtures only. Promotion/relegation playoffs arrive in the same
    // feed under other round names ("Finals - N"); they are not part of the
    // league, so they stay out of the game.
    if (!f.league.round.startsWith('Regular Season')) continue;
    if (!f.teams.home.id || !f.teams.away.id) continue;

    const status = mapApiFootballStatus(f.fixture.status.short);
    let winnerId: string | null = null;
    if (f.teams.home.winner === true) winnerId = apiFootballTeamUuid(f.teams.home.id);
    else if (f.teams.away.winner === true) winnerId = apiFootballTeamUuid(f.teams.away.id);

    matches.push({
      external_match_id: `af-${f.fixture.id}`,
      competition_id: competition.id,
      home_team_id: apiFootballTeamUuid(f.teams.home.id),
      away_team_id: apiFootballTeamUuid(f.teams.away.id),
      kickoff_time: f.fixture.date,
      venue: f.fixture.venue?.name ?? null,
      stage: stageLabel(f.league.round),
      is_knockout: false,
      status,
      home_score: status === 'final' || status === 'live' ? f.goals.home : null,
      away_score: status === 'final' || status === 'live' ? f.goals.away : null,
      winner_team_id: status === 'final' ? winnerId : null,
    });
  }

  return { teams, matches };
}
