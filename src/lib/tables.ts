/**
 * Weekly Six tables (round and season), built from the six_table() database
 * function. Ranking and movement are pure so they can be tested.
 */

export type SixTableRow = {
  user_id: string | null;
  display_name: string;
  is_brain: boolean;
  points: number;
  exact_scores: number;
  correct_results: number;
  picks_scored: number;
  big_call_points: number;
};

export type RankedRow = SixTableRow & {
  key: string;
  rank: number;
  /** Places gained since the previous result (negative = dropped), or null when new to the table. */
  move: number | null;
};

const keyOf = (row: SixTableRow) => (row.is_brain ? 'brain' : (row.user_id ?? row.display_name));

/**
 * Order by points, then exact scores, then right results. Players level on
 * all three share a rank (1, 2, 2, 4), and are listed by name.
 */
export function rankRows(rows: SixTableRow[]): Omit<RankedRow, 'move'>[] {
  const sorted = [...rows].sort(
    (a, b) =>
      b.points - a.points ||
      b.exact_scores - a.exact_scores ||
      b.correct_results - a.correct_results ||
      a.display_name.localeCompare(b.display_name),
  );
  let rank = 0;
  return sorted.map((row, i) => {
    const prev = sorted[i - 1];
    const tied =
      prev && prev.points === row.points && prev.exact_scores === row.exact_scores && prev.correct_results === row.correct_results;
    if (!tied) rank = i + 1;
    return { ...row, key: keyOf(row), rank };
  });
}

/** Rank the table now and before the latest result, and record who moved. */
export function rankWithMovement(now: SixTableRow[], before: SixTableRow[] | null): RankedRow[] {
  const previous = new Map(rankRows(before ?? []).map((r) => [r.key, r.rank]));
  return rankRows(now).map((row) => {
    const was = previous.get(row.key);
    return { ...row, move: before === null ? 0 : was === undefined ? null : was - row.rank };
  });
}

export function ordinal(n: number) {
  const mod100 = n % 100;
  if (mod100 >= 11 && mod100 <= 13) return `${n}th`;
  return `${n}${({ 1: 'st', 2: 'nd', 3: 'rd' } as Record<number, string>)[n % 10] ?? 'th'}`;
}

/** How a finished round went against the Brain. */
export function brainLine(points: number, brain: number) {
  const gap = points - brain;
  if (gap > 0) return `You beat the Brain by ${gap}`;
  if (gap < 0) return `The Brain beat you by ${-gap}`;
  return 'You drew with the Brain';
}

export type TableView = 'round' | 'season' | 'all';

export type RoundInfo = { number: number; startsAt: string; endsAt: string; lastResultAt: string | null };

/**
 * Which round the round view shows: the one asked for, else this round once it
 * has a result, else the latest round with results, else this round (empty).
 */
export function pickRound(rounds: RoundInfo[], current: number, now: number, requested?: string): RoundInfo | undefined {
  const started = rounds.filter((r) => Date.parse(r.startsAt) <= now);
  return (
    rounds.find((r) => String(r.number) === requested) ??
    started.find((r) => r.number === current && r.lastResultAt) ??
    [...started].reverse().find((r) => r.lastResultAt) ??
    rounds.find((r) => r.number === current) ??
    rounds[0]
  );
}

/** Rounds covered by a view, and when its latest result came in (for movement arrows). */
export function tableScope(
  view: 'round' | 'season',
  round: RoundInfo | undefined,
  rounds: RoundInfo[],
  now: number,
): { from: number; to: number; lastResultAt: string | null } | null {
  if (view === 'season') {
    const started = rounds.filter((r) => Date.parse(r.startsAt) <= now);
    return {
      from: 1,
      to: Math.max(1, ...started.map((r) => r.number)),
      lastResultAt: started.map((r) => r.lastResultAt).filter((x): x is string => Boolean(x)).sort().at(-1) ?? null,
    };
  }
  return round ? { from: round.number, to: round.number, lastResultAt: round.lastResultAt } : null;
}

/** All-time leaderboard rows in the same shape as the round and season tables. */
export function fromLeaderboard(rows: {
  user_id: string;
  display_name: string | null;
  total_points: number;
  exact_scores: number;
  correct_outcomes: number;
  total_predictions: number;
}[]): RankedRow[] {
  return rankRows(
    rows.map((r) => ({
      user_id: r.user_id,
      display_name: r.display_name ?? 'Anonymous fan',
      is_brain: false,
      points: r.total_points,
      exact_scores: r.exact_scores,
      correct_results: r.correct_outcomes,
      picks_scored: r.total_predictions,
      big_call_points: 0,
    })),
  ).map((r) => ({ ...r, move: 0 }));
}

/** The "where you stand" card text for a ranked table. */
export function standingSummary(rows: RankedRow[], userId: string | null, view: TableView) {
  const mine = userId ? (rows.find((r) => r.user_id === userId) ?? null) : null;
  const brain = rows.find((r) => r.is_brain) ?? null;
  const emptyLine =
    view === 'all' ? 'Make a prediction to get on the board.' : 'Make your Weekly Six picks to get on the table.';
  const emptyHint =
    view === 'season'
      ? 'Every Weekly Six pick this season counts.'
      : view === 'round'
        ? 'Only this round’s six count here.'
        : 'Every pick you make counts here, Six or not.';
  if (!mine) return { mine, line: emptyLine, hint: emptyHint };

  const ahead = rows.filter((r) => r.rank < mine.rank).at(-1);
  const pts = (n: number) => `${n} ${n === 1 ? 'point' : 'points'}`;
  const line =
    view === 'all' || mine.move === 0
      ? pts(mine.points)
      : mine.move === null
        ? 'New on the table'
        : mine.move > 0
          ? `Up ${mine.move} ${mine.move === 1 ? 'place' : 'places'} since the last result`
          : `Down ${-mine.move} since the last result`;
  let hint = ahead ? `${pts(ahead.points - mine.points)} behind ${ordinal(ahead.rank)}.` : 'Top of the table. Hold on to it.';
  if (brain) {
    const gap = mine.points - brain.points;
    hint += gap > 0 ? ` ${gap} ahead of the Brain.` : gap < 0 ? ` The Brain is ${-gap} ahead of you.` : ' Level with the Brain.';
  }
  return { mine, line, hint };
}

const dayMonth = new Intl.DateTimeFormat('en-ZA', { day: 'numeric', month: 'short', timeZone: 'Africa/Johannesburg' });

/** "28 Dec to 3 Jan": a round runs Monday to Sunday; ends_at is the next Monday 00:00 SAST. */
export function roundDates(r: RoundInfo) {
  const lastDay = new Date(new Date(r.endsAt).getTime() - 60_000);
  return `${dayMonth.format(new Date(r.startsAt))} to ${dayMonth.format(lastDay)}`;
}
