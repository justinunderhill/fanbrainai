import type { SupabaseClient } from '@supabase/supabase-js';
import { getStandings } from '@/lib/standings';

/**
 * Weekly Six rounds. A round runs Monday 00:00 to Sunday 23:59 SAST (UTC+2, no
 * daylight saving). Round 1 starts Monday 28 December 2026, the same instant
 * the gentler scoring starts (see GENTLE_SCORING_FROM in scoring.ts).
 */
export const ROUND_ONE_START = '2026-12-27T22:00:00Z';
const ROUND_ONE_MS = Date.parse(ROUND_ONE_START);
const WEEK_MS = 7 * 86_400_000;
export const SLOTS = 6;

/** Matches closer to kickoff than this aren't added to a round, so nobody is surprised by a pick that's about to lock. */
const MIN_LEAD_MS = 60 * 60_000;

export function roundNumberAt(time: number): number {
  return Math.floor((time - ROUND_ONE_MS) / WEEK_MS) + 1;
}

export function roundWindow(number: number): { startsAt: string; endsAt: string } {
  const start = ROUND_ONE_MS + (number - 1) * WEEK_MS;
  return { startsAt: new Date(start).toISOString(), endsAt: new Date(start + WEEK_MS).toISOString() };
}

export type Candidate = {
  id: string;
  competitionCode: string;
  kickoffTime: string;
  homeName: string;
  awayName: string;
  /** League position (1 = top) and table size, when the competition has a table. */
  homePos: number | null;
  awayPos: number | null;
  tableSize: number | null;
};

/**
 * Rivalries that make a match worth picking whatever the table says. Matched on
 * lower-case name fragments, since providers name clubs differently
 * ("Arsenal FC" vs "Arsenal").
 */
const RIVALRIES: [string, string][] = [
  ['kaizer chiefs', 'orlando pirates'],
  ['mamelodi sundowns', 'orlando pirates'],
  ['mamelodi sundowns', 'kaizer chiefs'],
  ['arsenal', 'tottenham'],
  ['liverpool', 'everton'],
  ['manchester city', 'manchester united'],
  ['liverpool', 'manchester united'],
  ['newcastle', 'sunderland'],
  ['arsenal', 'chelsea'],
  ['chelsea', 'tottenham'],
  ['arsenal', 'manchester united'],
  ['liverpool', 'manchester city'],
];

export function isRivalry(homeName: string, awayName: string): boolean {
  const h = homeName.toLowerCase();
  const a = awayName.toLowerCase();
  return RIVALRIES.some(([x, y]) => (h.includes(x) && a.includes(y)) || (h.includes(y) && a.includes(x)));
}

/** Small nudges so the six aren't all from one league: the Champions League is a big occasion, the PSL is the home crowd. */
const COMPETITION_BOOST: Record<string, number> = { CL: 0.6, PSL: 0.4 };

function competitionFamily(code: string): string {
  return code.replace(/\d+$/, '');
}

/**
 * How much a match deserves a Weekly Six slot. Higher is bigger. Built from
 * stored facts only (table positions, a rivalry list), never from AI.
 */
export function matchImportance(c: Candidate): number {
  let score = COMPETITION_BOOST[competitionFamily(c.competitionCode)] ?? 0;
  if (isRivalry(c.homeName, c.awayName)) score += 3;
  if (c.homePos && c.awayPos && c.tableSize) {
    const n = c.tableSize;
    const strength = ((n + 1 - c.homePos) / n + (n + 1 - c.awayPos) / n) / 2;
    const closeness = 1 - Math.abs(c.homePos - c.awayPos) / n;
    score += 2 * strength + closeness;
  } else {
    score += 1.5;
  }
  return score;
}

/**
 * Choose matches for the free slots of a round. Every competition with a
 * candidate gets at least one slot (its biggest match); the rest go to the
 * biggest matches overall, at most four from one competition when two are
 * playing and three when all three are. `existing` are matches already in the round.
 */
export function pickMatches(
  candidates: Candidate[],
  existing: { competitionCode: string }[],
  freeSlots: number,
): Candidate[] {
  if (freeSlots <= 0 || candidates.length === 0) return [];
  const ranked = [...candidates].sort(
    (a, b) => matchImportance(b) - matchImportance(a) || a.kickoffTime.localeCompare(b.kickoffTime) || a.id.localeCompare(b.id),
  );
  const families = new Set([...ranked, ...existing].map((c) => competitionFamily(c.competitionCode)));
  // Two leagues playing: up to four from one. All three: up to three each.
  const cap = families.size >= 3 ? 3 : families.size === 2 ? 4 : SLOTS;
  const count = new Map<string, number>();
  for (const e of existing) {
    const f = competitionFamily(e.competitionCode);
    count.set(f, (count.get(f) ?? 0) + 1);
  }
  const chosen: Candidate[] = [];
  const take = (c: Candidate) => {
    const f = competitionFamily(c.competitionCode);
    chosen.push(c);
    count.set(f, (count.get(f) ?? 0) + 1);
  };

  // One per competition that isn't represented yet.
  for (const c of ranked) {
    if (chosen.length >= freeSlots) break;
    if (!count.get(competitionFamily(c.competitionCode))) take(c);
  }
  // Then the biggest remaining matches, within the cap.
  for (const c of ranked) {
    if (chosen.length >= freeSlots) break;
    if (chosen.includes(c)) continue;
    if ((count.get(competitionFamily(c.competitionCode)) ?? 0) < cap) take(c);
  }
  // If the cap left slots empty (a quiet week), fill them anyway.
  for (const c of ranked) {
    if (chosen.length >= freeSlots) break;
    if (!chosen.includes(c)) take(c);
  }
  return chosen;
}

type CandidateRow = {
  id: string;
  kickoff_time: string;
  home_team_id: string;
  away_team_id: string;
  competition: { id: string; code: string };
  home_team: { name: string };
  away_team: { name: string };
};

/**
 * Make sure the current and next round exist and have six matches. Run by the
 * fixture sync after fixtures are written. Never removes a match from a round;
 * only fills empty slots, so an admin pick (source = 'admin') always stays.
 */
export async function ensureRounds(supabase: SupabaseClient, now = Date.now()): Promise<Record<number, number>> {
  const current = roundNumberAt(now);
  const added: Record<number, number> = {};
  const positions = new Map<string, Map<string, { pos: number; size: number }>>();

  async function tableFor(competitionId: string) {
    if (!positions.has(competitionId)) {
      const rows = await getStandings(supabase, competitionId);
      const map = new Map<string, { pos: number; size: number }>();
      rows.forEach((r, i) => map.set(r.team.id, { pos: i + 1, size: rows.length }));
      positions.set(competitionId, map);
    }
    return positions.get(competitionId)!;
  }

  for (const number of [current, current + 1]) {
    if (number < 1) continue;
    const { startsAt, endsAt } = roundWindow(number);

    const { error: insertErr } = await supabase
      .from('rounds')
      .upsert({ number, starts_at: startsAt, ends_at: endsAt }, { onConflict: 'number', ignoreDuplicates: true });
    if (insertErr) throw new Error(`rounds upsert: ${insertErr.message}`);
    const { data: round, error: roundErr } = await supabase.from('rounds').select('id').eq('number', number).single();
    if (roundErr || !round) throw new Error(`rounds lookup: ${roundErr?.message ?? 'missing'}`);

    const { data: inRound, error: inRoundErr } = await supabase
      .from('round_matches')
      .select('match_id, slot, match:matches!inner(competition:competitions!inner(code))')
      .eq('round_id', round.id)
      .overrideTypes<{ match_id: string; slot: number; match: { competition: { code: string } } }[], { merge: false }>();
    if (inRoundErr) throw new Error(`round matches lookup: ${inRoundErr.message}`);
    const taken = inRound ?? [];
    const freeSlots = Array.from({ length: SLOTS }, (_, i) => i + 1).filter((s) => !taken.some((t) => t.slot === s));
    if (freeSlots.length === 0) continue;

    const earliest = new Date(Math.max(Date.parse(startsAt), now + MIN_LEAD_MS)).toISOString();
    const { data: rows, error: candErr } = await supabase
      .from('matches')
      .select(
        'id, kickoff_time, home_team_id, away_team_id, competition:competitions!inner(id, code, is_active), ' +
          'home_team:teams!matches_home_team_id_fkey(name), away_team:teams!matches_away_team_id_fkey(name)',
      )
      .eq('status', 'scheduled')
      .eq('competition.is_active', true)
      .gte('kickoff_time', earliest)
      .lt('kickoff_time', endsAt)
      .order('kickoff_time')
      .overrideTypes<CandidateRow[], { merge: false }>();
    if (candErr) throw new Error(`round candidates: ${candErr.message}`);

    const takenIds = new Set(taken.map((t) => t.match_id));
    const candidates: Candidate[] = [];
    for (const row of rows ?? []) {
      if (takenIds.has(row.id)) continue;
      const table = await tableFor(row.competition.id);
      const home = table.get(row.home_team_id);
      const away = table.get(row.away_team_id);
      candidates.push({
        id: row.id,
        competitionCode: row.competition.code,
        kickoffTime: row.kickoff_time,
        homeName: row.home_team.name,
        awayName: row.away_team.name,
        homePos: home?.pos ?? null,
        awayPos: away?.pos ?? null,
        tableSize: home?.size ?? away?.size ?? null,
      });
    }

    const picks = pickMatches(
      candidates,
      taken.map((t) => ({ competitionCode: t.match.competition.code })),
      freeSlots.length,
    );
    if (picks.length === 0) continue;

    const { error: addErr } = await supabase
      .from('round_matches')
      .insert(picks.map((p, i) => ({ round_id: round.id, match_id: p.id, slot: freeSlots[i], source: 'auto' })));
    if (addErr) throw new Error(`round matches insert: ${addErr.message}`);
    added[number] = picks.length;
  }

  return added;
}
