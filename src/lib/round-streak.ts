import type { SupabaseClient } from '@supabase/supabase-js';
import { roundNumberAt } from '@/lib/rounds';
import { fetchAllPages } from '@/lib/supabase/queries';

/**
 * Round streak: Weekly Six rounds played in a row, whatever the results. (The
 * "right results in a row" streak in scoring.ts is a separate stat.)
 *
 * A round is played once the player has a pick on at least one of its six.
 * One missed round per calendar month is forgiven: it doesn't add to the
 * streak, but doesn't end it either. A round belongs to the month its Monday
 * falls in (SAST).
 *
 * Comeback: a streak of two or more that ends can be brought back once. The
 * next round the player plays, however long they were away, restores its old
 * length instead of starting at 1. If the restored streak ends too, it's gone.
 */
export type StreakRound = {
  number: number;
  startsAt: string;
  /** False once every match in the round has locked. */
  open: boolean;
};

export type RoundStreak = {
  current: number;
  best: number;
  /** This week's round: played, still open to play, or gone. */
  thisRound: 'played' | 'open' | 'missed';
  /** Month this week's round belongs to, e.g. "January". */
  month: string;
  /** Whether that month's free miss has been used on the current streak. */
  freeMissUsed: boolean;
  /** Length of the ended streak that playing one round would bring back, if any. */
  comeback: number | null;
  /** This week's round is the one that brought the streak back. */
  restored: boolean;
};

const monthName = new Intl.DateTimeFormat('en-ZA', { month: 'long', timeZone: 'Africa/Johannesburg' });
const monthKey = new Intl.DateTimeFormat('en-ZA', { year: 'numeric', month: '2-digit', timeZone: 'Africa/Johannesburg' });

/** Rounds after `current` are ignored, so picking next week's six early counts once that week starts. */
export function roundStreak(rounds: StreakRound[], played: Set<number>, current: number): RoundStreak | null {
  const started = rounds.filter((r) => r.number <= current).sort((a, b) => a.number - b.number);
  const latest = started.at(-1);
  if (!latest) return null;

  let run = 0;
  let best = 0;
  let missedMonth: string | null = null;
  let comeback: number | null = null;
  let usedComeback = false;
  let restoredIn: number | null = null;
  for (const round of started) {
    const month = monthKey.format(new Date(round.startsAt));
    if (played.has(round.number)) {
      if (run === 0) usedComeback = comeback !== null;
      if (comeback !== null) {
        run = comeback;
        comeback = null;
        restoredIn = round.number;
      } else {
        run += 1;
      }
      best = Math.max(best, run);
    } else if (round.number === current && round.open) {
      // Still time to play this one.
    } else if (run > 0) {
      if (missedMonth === month) {
        if (run >= 2 && !usedComeback) comeback = run;
        run = 0;
      }
      missedMonth = month;
    }
  }

  const start = new Date(latest.startsAt);
  return {
    current: run,
    best,
    thisRound: played.has(latest.number) ? 'played' : latest.number === current && latest.open ? 'open' : 'missed',
    month: monthName.format(start),
    freeMissUsed: missedMonth === monthKey.format(start),
    comeback,
    restored: restoredIn === latest.number,
  };
}

type RoundRow = {
  number: number;
  starts_at: string;
  round_matches: { match: { status: string; kickoff_time: string } | null }[];
};
export type PlayedRow = { match: { round_matches: { round: { number: number } }[] } };

/** Select list for PlayedRow: the rounds a pick's match belongs to. Picks outside the Weekly Six drop out. */
export const PLAYED_ROUNDS_SELECT = 'id, match:matches!inner(round_matches!inner(round:rounds!inner(number)))';

/** Every round up to this week's that had matches to play. */
export async function loadStreakRounds(supabase: SupabaseClient, now: number): Promise<StreakRound[]> {
  const { data, error } = await supabase
    .from('rounds')
    .select('number, starts_at, round_matches(match:matches(status, kickoff_time))')
    .lte('number', roundNumberAt(now))
    .order('number')
    .overrideTypes<RoundRow[], { merge: false }>();
  if (error) throw new Error(error.message);
  return (
    (data ?? [])
      // A round with no matches couldn't be played, so it can't be missed.
      .filter((r) => r.round_matches.length > 0)
      .map((r) => ({
        number: r.number,
        startsAt: r.starts_at,
        open: r.round_matches.some(({ match }) => match?.status === 'scheduled' && Date.parse(match.kickoff_time) > now),
      }))
  );
}

/** The signed-in player's round streak, or null if it can't be worked out. */
export async function fetchRoundStreak(supabase: SupabaseClient, userId: string, now = Date.now()): Promise<RoundStreak | null> {
  try {
    const [rounds, picks] = await Promise.all([
      loadStreakRounds(supabase, now),
      fetchAllPages<PlayedRow>((from, to) =>
        supabase
          .from('predictions')
          .select(PLAYED_ROUNDS_SELECT)
          .eq('user_id', userId)
          .order('id')
          .range(from, to)
          .overrideTypes<PlayedRow[], { merge: false }>(),
      ),
    ]);
    const played = new Set(picks.flatMap((p) => p.match.round_matches.map((rm) => rm.round.number)));
    return roundStreak(rounds, played, roundNumberAt(now));
  } catch (error) {
    console.error('round streak failed', error);
    return null;
  }
}
