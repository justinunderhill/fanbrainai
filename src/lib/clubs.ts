import type { Competition } from '@/lib/types';

/** Leagues a player can pick a club in. Competition codes are the league plus a season year (PSL2026, PL2026). */
export const CLUB_LEAGUES = [
  { league: 'PSL', label: 'PSL' },
  { league: 'PL', label: 'Premier League' },
] as const;

export type ClubLeague = (typeof CLUB_LEAGUES)[number]['league'];

/** The active competition for a league, e.g. PL -> PL2026. Codes are the prefix plus a season year. */
export function competitionForLeague(competitions: Competition[], league: ClubLeague): Competition | undefined {
  return competitions.find((c) => c.is_active && new RegExp(`^${league}\\d+$`).test(c.code));
}

/** Where to send a newly signed-up player: step 2 of sign-up, then on to `next`. */
export function onboardingPath(next: string | null) {
  const target = next && next.startsWith('/') && !next.startsWith('//') && next !== '/' ? next : '/six';
  return `/clubs?welcome=1&next=${encodeURIComponent(target)}`;
}
