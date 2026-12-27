/**
 * Provider-neutral row shapes every fixture adapter normalizes into (ADR-001).
 * The sync route only ever sees these, never a provider's raw payload.
 *
 * Server-only helpers live alongside: deterministic ids, so the same provider
 * team always maps to the same FanBrain team row across runs and machines.
 */
import { createHash } from 'node:crypto';

export type MatchStatus = 'scheduled' | 'live' | 'final' | 'postponed';

export type TeamRow = {
  id: string;
  name: string;
  country_code: string;
  group_name: string | null;
  emoji_flag: string;
  crest_url: string | null;
  is_national_team: boolean;
};

export type MatchRow = {
  external_match_id: string;
  competition_id: string;
  home_team_id: string;
  away_team_id: string;
  kickoff_time: string;
  venue: string | null;
  stage: string;
  is_knockout: boolean;
  status: MatchStatus;
  home_score: number | null;
  away_score: number | null;
  winner_team_id: string | null;
};

/** One row from the `competitions` table, as much as an adapter needs. */
export type CompetitionRef = {
  id: string;
  /** The provider's own competition id or code, e.g. 'PL' (football-data) or '288' (API-Football). */
  providerCode: string;
  season: string;
  /** 'national' for a national-team tournament (WC), 'club' otherwise. Decides
   *  each synced team's is_national_team flag (see 0008 migration). */
  type: 'club' | 'national';
};

export type AdapterResult = { teams: TeamRow[]; matches: MatchRow[] };

// Fixed namespace so team ids are stable across runs/machines.
const UUID_NAMESPACE = '6ba7b810-9dad-11d1-80b4-00c04fd430c8';

/** Deterministic UUID v5 (SHA-1 based) so the same input always maps to the same id. */
export function uuidv5(name: string): string {
  const ns = Buffer.from(UUID_NAMESPACE.replace(/-/g, ''), 'hex');
  const bytes = createHash('sha1').update(Buffer.concat([ns, Buffer.from(name, 'utf8')])).digest().subarray(0, 16);
  bytes[6] = (bytes[6] & 0x0f) | 0x50; // version 5
  bytes[8] = (bytes[8] & 0x3f) | 0x80; // RFC 4122 variant
  const h = bytes.toString('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20, 32)}`;
}

/** Flag for a two-letter ISO country code, built from regional indicator code points. */
export function flagFromIso2(iso2: string): string {
  return String.fromCodePoint(...iso2.toUpperCase().split('').map((c) => 0x1f1e6 + c.charCodeAt(0) - 65));
}
