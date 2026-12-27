import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';
import type { MatchStatus, Team } from '@/lib/types';

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

// All users (and the app owner) are in South Africa, so render kickoff times in
// SAST (UTC+2, no DST) regardless of where the code runs — the Vercel server is
// UTC, which previously made a 21:00 SAST kickoff show as "07:00 PM".
const kickoffFormatter = new Intl.DateTimeFormat('en-ZA', {
  weekday: 'short',
  day: '2-digit',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
  timeZone: 'Africa/Johannesburg',
});

export function formatKickoff(input: string) {
  return kickoffFormatter.format(new Date(input));
}

// A scheduled match stays actionable until kickoff. Returns a short, human label for the
// card chip — a countdown for scheduled matches, otherwise the lifecycle state. Computed at
// render (server-side, UTC instant vs absolute kickoff), so it won't tick live, which matches
// the rest of the static card.
export function matchStateLabel(match: { status: MatchStatus; kickoff_time: string }): string {
  switch (match.status) {
    case 'live':
      return 'Live';
    case 'final':
      return 'Final';
    case 'postponed':
      return 'Postponed';
    default: {
      const ms = new Date(match.kickoff_time).getTime() - Date.now();
      if (ms <= 0) return 'Locked';
      const minutes = Math.round(ms / 60000);
      if (minutes < 2) return 'Locks soon';
      if (minutes < 60) return `Locks in ${minutes}m`;
      const hours = Math.round(minutes / 60);
      if (hours < 24) return `Locks in ${hours}h`;
      return `Locks in ${Math.round(hours / 24)}d`;
    }
  }
}

// Fan personality types are phrased with their own article ("The Tactical Nerd"), so a
// sentence like "Jay is ${type}" needs none added — otherwise it reads "is a The Tactical
// Nerd". Only prepend "a/an" if a type somehow arrives without a leading article.
export function fanTypePhrase(type: string): string {
  const trimmed = type.trim();
  if (/^(the|a|an)\s/i.test(trimmed)) return trimmed;
  return `${/^[aeiou]/i.test(trimmed) ? 'an' : 'a'} ${trimmed}`;
}

// Resolve a stored advance pick (predicted_winner_team_id) to one of the match's two
// teams for display, or null when there's no pick. Shared by every surface that shows a
// fan's "to advance on penalties" call.
export function advancingTeam(
  winnerTeamId: string | null,
  match: { home_team: Team; away_team: Team },
): Team | null {
  if (!winnerTeamId) return null;
  if (match.home_team.id === winnerTeamId) return match.home_team;
  if (match.away_team.id === winnerTeamId) return match.away_team;
  return null;
}

export function getOutcome(homeScore: number, awayScore: number) {
  if (homeScore > awayScore) return 'HOME';
  if (awayScore > homeScore) return 'AWAY';
  return 'DRAW';
}

const SHORT_TEAM_NAMES: Record<string, string> = {
  'Manchester United': 'Man United',
  'Manchester City': 'Man City',
  'Brighton & Hove Albion': 'Brighton',
  'Tottenham Hotspur': 'Tottenham',
  'Nottingham Forest': 'Nottm Forest',
  'Wolverhampton Wanderers': 'Wolves',
  'West Ham United': 'West Ham',
  'Newcastle United': 'Newcastle',
  'Leeds United': 'Leeds',
  'Mamelodi Sundowns': 'Sundowns',
  'Paris Saint-Germain': 'PSG',
};

/** A name that fits a phone card: "Brighton & Hove Albion FC" becomes "Brighton". */
export function shortTeamName(name: string): string {
  const trimmed = name.replace(/^(AFC|FC)\s+/, '').replace(/\s+(AFC|FC|CF)$/, '').trim();
  return SHORT_TEAM_NAMES[trimmed] ?? trimmed;
}

/** Short competition name for chips and row labels, from its code (PL2026 -> Premier League). */
export function competitionLabel(code: string | undefined, name = ''): string {
  const family = (code ?? '').replace(/\d+$/, '');
  if (family === 'PL') return 'Premier League';
  if (family === 'CL') return 'Champions League';
  if (family === 'PSL') return 'PSL';
  if (family === 'WC') return 'World Cup';
  return name;
}

/**
 * Human stage text. Provider codes that slipped through unlabelled
 * (e.g. REGULAR_SEASON) are turned into words rather than shown raw.
 */
export function stageLabel(stage: string | null | undefined): string {
  if (!stage) return '';
  if (!/^[A-Z0-9_]+$/.test(stage)) return stage;
  const words = stage.toLowerCase().split('_').filter(Boolean).join(' ');
  return words.charAt(0).toUpperCase() + words.slice(1);
}

const dayKeyFormatter = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Johannesburg' });
const dayHeadingFormatter = new Intl.DateTimeFormat('en-ZA', {
  weekday: 'long',
  day: 'numeric',
  month: 'long',
  timeZone: 'Africa/Johannesburg',
});
const timeFormatter = new Intl.DateTimeFormat('en-ZA', {
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
  timeZone: 'Africa/Johannesburg',
});

/** Kickoff time of day in SAST, e.g. 21:30. */
export function kickoffTime(input: string): string {
  return timeFormatter.format(new Date(input));
}

/** SAST calendar day (YYYY-MM-DD) of an instant. */
export function sastDay(input: string | number | Date): string {
  return dayKeyFormatter.format(new Date(input));
}

/** "Today", "Tomorrow", "Yesterday" or "Tuesday 29 December", in SAST. */
export function dayHeading(day: string, now: number): string {
  const today = sastDay(now);
  const offset = Math.round((Date.parse(`${day}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000);
  if (offset === 0) return 'Today';
  if (offset === 1) return 'Tomorrow';
  if (offset === -1) return 'Yesterday';
  return dayHeadingFormatter.format(new Date(`${day}T12:00:00+02:00`));
}

/** Group items by SAST day, keeping their order. */
export function groupByDay<T>(items: T[], kickoff: (item: T) => string): { day: string; items: T[] }[] {
  const groups: { day: string; items: T[] }[] = [];
  for (const item of items) {
    const day = sastDay(kickoff(item));
    const last = groups.at(-1);
    if (last && last.day === day) last.items.push(item);
    else groups.push({ day, items: [item] });
  }
  return groups;
}

