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
