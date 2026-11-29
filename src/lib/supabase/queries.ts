import type { PostgrestError } from '@supabase/supabase-js';

const TEAM_FIELDS = 'id, name, country_code, group_name, emoji_flag, crest_url, is_national_team';

/**
 * Select list that returns a `matches` row in the same shape as the
 * `matches_with_teams` view (MatchWithTeams). Unlike the view it can be
 * embedded from `predictions` (`match:matches(...)`), so a user's picks and
 * their matches come back in one query instead of fetching every match.
 */
export const MATCH_WITH_TEAMS_SELECT =
  'id, competition_id, stage, venue, kickoff_time, status, home_score, away_score, is_knockout, ' +
  `home_team:teams!matches_home_team_id_fkey(${TEAM_FIELDS}), ` +
  `away_team:teams!matches_away_team_id_fkey(${TEAM_FIELDS})`;

// PostgREST's default max-rows. Requests past it are silently truncated, so
// anything that can grow beyond it must page.
const PAGE_SIZE = 1000;

/**
 * Fetch every row of a query by paging with .range(). The builder must apply a
 * stable .order() so pages don't overlap or skip rows.
 */
export async function fetchAllPages<T>(
  page: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: PostgrestError | null }>,
): Promise<T[]> {
  const rows: T[] = [];
  for (let from = 0; ; from += PAGE_SIZE) {
    const { data, error } = await page(from, from + PAGE_SIZE - 1);
    if (error) throw new Error(error.message);
    rows.push(...(data ?? []));
    if (!data || data.length < PAGE_SIZE) return rows;
  }
}

/** Split ids into chunks small enough for an `.in()` filter in a GET URL. */
export function chunk<T>(items: T[], size = 100): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}
