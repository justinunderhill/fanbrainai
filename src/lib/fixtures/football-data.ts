/**
 * football-data.org adapter. Fetches teams + matches for a given competition
 * (identified by the provider's own competition code, e.g. `WC`, `PL`, `CL`)
 * and season, and normalizes them into rows for our `teams` and `matches`
 * tables. Re-running is idempotent: teams use a deterministic UUID (v5)
 * derived from the football-data id, and matches upsert by
 * `external_match_id` — so the same job both seeds fixtures and syncs
 * results as scores come in.
 *
 * Server-only. Never import into client components (uses the API token).
 */
import { uuidv5, type AdapterResult, type CompetitionRef, type MatchRow, type MatchStatus, type TeamRow } from './types';

export type { CompetitionRef, MatchRow, TeamRow } from './types';

const API_BASE = 'https://api.football-data.org/v4';

export function teamUuid(footballDataTeamId: number): string {
  return uuidv5(`football-data:team:${footballDataTeamId}`);
}

/** football-data `area.code` -> flag emoji, for all 48 qualified nations (+ neutral fallback). */
const FLAG_BY_AREA_CODE: Record<string, string> = {
  ALG: '🇩🇿', ARG: '🇦🇷', AUS: '🇦🇺', AUT: '🇦🇹', BEL: '🇧🇪', BIH: '🇧🇦', BRA: '🇧🇷',
  CAN: '🇨🇦', CPV: '🇨🇻', COL: '🇨🇴', COD: '🇨🇩', HRV: '🇭🇷', CUW: '🇨🇼', CZE: '🇨🇿',
  ECU: '🇪🇨', EGY: '🇪🇬', ENG: '🏴󠁧󠁢󠁥󠁮󠁧󠁿', FRA: '🇫🇷', DEU: '🇩🇪', GHA: '🇬🇭', HTI: '🇭🇹',
  IRN: '🇮🇷', IRQ: '🇮🇶', CIV: '🇨🇮', JPN: '🇯🇵', JOR: '🇯🇴', MEX: '🇲🇽', MAR: '🇲🇦',
  NLD: '🇳🇱', NZL: '🇳🇿', NOR: '🇳🇴', PAN: '🇵🇦', PRY: '🇵🇾', POR: '🇵🇹', QAT: '🇶🇦',
  KSA: '🇸🇦', SCO: '🏴󠁧󠁢󠁳󠁣󠁴󠁿', SEN: '🇸🇳', RSA: '🇿🇦', KOR: '🇰🇷', ESP: '🇪🇸', SWE: '🇸🇪',
  CHE: '🇨🇭', TUN: '🇹🇳', TUR: '🇹🇷', USA: '🇺🇸', URY: '🇺🇾', UZB: '🇺🇿',
};

function flagFor(areaCode: string | undefined): string {
  return (areaCode && FLAG_BY_AREA_CODE[areaCode]) || '🏳️';
}

/** football-data `stage` -> our human-readable `matches.stage` text. */
const STAGE_LABELS: Record<string, string> = {
  GROUP_STAGE: 'Group stage',
  LAST_32: 'Round of 32',
  LAST_16: 'Round of 16',
  QUARTER_FINALS: 'Quarter-final',
  SEMI_FINALS: 'Semi-final',
  THIRD_PLACE: 'Third-place playoff',
  FINAL: 'Final',
  PLAYOFFS: 'Knockout play-offs',
};

/** League-style stages read better with the matchday: "Matchday 18", "League phase, matchday 7". */
function stageText(stage: string, matchday: number | null | undefined): string {
  if (stage === 'REGULAR_SEASON') return matchday ? `Matchday ${matchday}` : 'League';
  if (stage === 'LEAGUE_STAGE') return matchday ? `League phase, matchday ${matchday}` : 'League phase';
  return STAGE_LABELS[stage] ?? stage;
}

// Explicit allowlist of football-data stage codes that are knockout ties (a
// level scoreline needs a penalty-shootout winner). Anything not listed here
// — GROUP_STAGE, a league's REGULAR_SEASON, or any other unmapped code —
// is NOT a knockout tie, so an ordinary league draw is never misidentified
// as one. Deliberately the inverse of the old isKnockoutStage() heuristic
// (src/lib/utils.ts), which treated everything except the literal string
// 'Group stage' as a knockout.
const KNOCKOUT_STAGE_CODES = new Set([
  'LAST_32',
  'LAST_16',
  'QUARTER_FINALS',
  'SEMI_FINALS',
  'THIRD_PLACE',
  'FINAL',
]);

/** football-data `status` -> our `match_status` enum. */
function mapStatus(status: string): MatchStatus {
  switch (status) {
    case 'IN_PLAY':
    case 'PAUSED':
      return 'live';
    case 'FINISHED':
    case 'AWARDED':
      return 'final';
    case 'POSTPONED':
    case 'SUSPENDED':
    case 'CANCELLED':
      return 'postponed';
    default:
      return 'scheduled'; // SCHEDULED, TIMED
  }
}

type RawTeam = { id: number; name: string; tla: string | null; crest?: string | null; area?: { code?: string } };
type RawMatch = {
  id: number;
  utcDate: string;
  status: string;
  stage: string;
  group: string | null;
  venue?: string | null;
  matchday?: number | null;
  homeTeam: { id: number | null };
  awayTeam: { id: number | null };
  score: {
    winner: string | null;
    duration?: string;
    fullTime: { home: number | null; away: number | null };
    penalties?: { home: number | null; away: number | null } | null;
  };
};

async function fetchJson(path: string, token: string) {
  // `no-store`: each sync must see live standings. Without it Next.js can cache
  // the upstream response and feed a stale snapshot into the sync, which then
  // reverts freshly-finished matches back to 'scheduled' (see the downgrade guard
  // in the sync route). Results must always reflect the current API state.
  const res = await fetch(`${API_BASE}${path}`, { headers: { 'X-Auth-Token': token }, cache: 'no-store' });
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new Error(`football-data ${path} -> HTTP ${res.status} ${body.slice(0, 200)}`);
  }
  return res.json();
}

/** Fetch + normalize one competition/season into upsert-ready team and match rows. */
export async function buildUpserts(token: string, competition: CompetitionRef): Promise<AdapterResult> {
  const [teamsData, matchesData] = await Promise.all([
    fetchJson(`/competitions/${competition.providerCode}/teams?season=${competition.season}`, token),
    fetchJson(`/competitions/${competition.providerCode}/matches?season=${competition.season}`, token),
  ]);

  const rawTeams: RawTeam[] = teamsData.teams ?? [];
  const rawMatches: RawMatch[] = matchesData.matches ?? [];

  // Derive each team's group letter from its group-stage matches.
  const groupByTeamId = new Map<number, string>();
  for (const m of rawMatches) {
    if (m.stage === 'GROUP_STAGE' && m.group && m.homeTeam.id && m.awayTeam.id) {
      const letter = m.group.replace('GROUP_', '');
      groupByTeamId.set(m.homeTeam.id, letter);
      groupByTeamId.set(m.awayTeam.id, letter);
    }
  }

  const teams: TeamRow[] = rawTeams.map((t) => ({
    id: teamUuid(t.id),
    name: t.name,
    country_code: t.tla ?? t.area?.code ?? '',
    group_name: groupByTeamId.get(t.id) ?? null,
    emoji_flag: flagFor(t.area?.code),
    crest_url: t.crest ?? null,
    is_national_team: competition.type === 'national',
  }));

  const matches: MatchRow[] = [];
  for (const m of rawMatches) {
    // Skip fixtures whose teams aren't decided yet (knockouts before the groups
    // resolve) — our schema requires both team FKs. They get imported on a later
    // run once the bracket fills in.
    if (!m.homeTeam.id || !m.awayTeam.id) continue;

    const status = mapStatus(m.status);
    // football-data's fullTime includes shootout goals (a 1-1 decided 3-4 on
    // penalties comes through as 4-5). Store the score after extra time; the
    // shootout result lives in winner_team_id, which is what scoring uses to
    // credit a correct "to advance on penalties" call.
    const shootout = m.score.duration === 'PENALTY_SHOOTOUT' ? m.score.penalties : null;
    const home = m.score.fullTime.home == null ? null : m.score.fullTime.home - (shootout?.home ?? 0);
    const away = m.score.fullTime.away == null ? null : m.score.fullTime.away - (shootout?.away ?? 0);
    let winnerId: string | null = null;
    if (m.score.winner === 'HOME_TEAM') winnerId = teamUuid(m.homeTeam.id);
    else if (m.score.winner === 'AWAY_TEAM') winnerId = teamUuid(m.awayTeam.id);

    matches.push({
      external_match_id: `fd-${m.id}`,
      competition_id: competition.id,
      home_team_id: teamUuid(m.homeTeam.id),
      away_team_id: teamUuid(m.awayTeam.id),
      kickoff_time: m.utcDate,
      venue: m.venue ?? null,
      stage: stageText(m.stage, m.matchday),
      is_knockout: KNOCKOUT_STAGE_CODES.has(m.stage),
      status,
      home_score: status === 'final' || status === 'live' ? home : null,
      away_score: status === 'final' || status === 'live' ? away : null,
      winner_team_id: status === 'final' ? winnerId : null,
    });
  }

  return { teams, matches };
}
