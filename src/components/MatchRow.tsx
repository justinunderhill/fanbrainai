import Link from 'next/link';
import { Check } from 'lucide-react';
import { TeamBadge } from '@/components/TeamBadge';
import type { MatchWithTeams } from '@/lib/types';
import { dayHeading, groupByDay, kickoffTime, shortTeamName } from '@/lib/utils';

export type RowFlags = {
  /** Competition name for the row, e.g. "Premier League". */
  competition?: string;
  predicted?: boolean;
  yourClub?: boolean;
};

/** One match as a compact, tappable row: time, both teams, score, and what it means for you. */
export function MatchRow({ match, competition, predicted = false, yourClub = false, now }: { match: MatchWithTeams; now: number } & RowFlags) {
  const started = match.status === 'live' || match.status === 'final';
  const open = match.status === 'scheduled' && Date.parse(match.kickoff_time) > now;
  const homeWon = match.status === 'final' && (match.home_score ?? 0) > (match.away_score ?? 0);
  const awayWon = match.status === 'final' && (match.away_score ?? 0) > (match.home_score ?? 0);

  const sides = [
    { team: match.home_team, score: match.home_score, won: homeWon },
    { team: match.away_team, score: match.away_score, won: awayWon },
  ];

  return (
    <Link
      href={`/matches/${match.id}`}
      className="flex min-h-[4.5rem] items-center gap-2 rounded-2xl bg-pitch-800 px-3 py-3 sm:gap-3 sm:px-3.5 transition-colors hover:bg-pitch-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-gold"
    >
      <span className={`shrink-0 text-center sm:w-12 ${match.status === 'final' ? 'w-6' : 'w-12'}`}>
        {match.status === 'live' ? (
          <span className="inline-flex items-center gap-1 text-sm font-extrabold uppercase text-gold">
            <span className="h-2 w-2 animate-pulse rounded-full bg-gold" aria-hidden="true" />
            Live
          </span>
        ) : match.status === 'final' ? (
          <span className="text-sm font-extrabold uppercase text-pitch-300">FT</span>
        ) : match.status === 'postponed' ? (
          <span className="text-sm font-extrabold uppercase text-pitch-300">TBC</span>
        ) : (
          <span className="font-display text-xl font-bold tabular-nums">{kickoffTime(match.kickoff_time)}</span>
        )}
      </span>

      <span className="flex min-w-0 flex-1 flex-col gap-1.5">
        {sides.map(({ team, score, won }) => (
          <span key={team.id} className="flex items-center gap-2">
            <TeamBadge team={team} size="sm" />
            <span className={`min-w-0 flex-1 truncate ${won ? 'font-extrabold' : 'font-semibold'} ${match.status === 'final' && !won ? 'text-pitch-200' : ''}`}>
              {shortTeamName(team.name)}
            </span>
            {started && <span className="w-5 text-right font-display text-xl font-bold tabular-nums">{score ?? 0}</span>}
          </span>
        ))}
      </span>

      <span className="flex w-[5.5rem] shrink-0 flex-col sm:w-24 items-end gap-1.5 text-right text-xs font-bold">
        {competition && <span className="max-w-full truncate text-pitch-300">{competition}</span>}
        {yourClub && <span className="rounded-full bg-chalk px-2 py-0.5 text-ink">Your club</span>}
        {predicted ? (
          <span className="inline-flex items-center gap-1 rounded-full bg-pitch-600 px-2 py-0.5 text-chalk">
            <Check size={12} strokeWidth={3} aria-hidden="true" /> Picked
          </span>
        ) : open ? (
          <span className="rounded-full bg-gold px-2 py-0.5 text-ink">Predict</span>
        ) : null}
      </span>
    </Link>
  );
}

/** Matches grouped under SAST day headings ("Today", "Saturday 2 January"). */
export function MatchDayList({
  matches,
  flags,
  now,
}: {
  matches: MatchWithTeams[];
  flags: (match: MatchWithTeams) => RowFlags;
  now: number;
}) {
  return (
    <div className="flex flex-col gap-5">
      {groupByDay(matches, (m) => m.kickoff_time).map((group) => (
        <section key={group.day} aria-label={dayHeading(group.day, now)}>
          <h3 className="mb-2 text-sm font-extrabold uppercase tracking-wide text-pitch-300">{dayHeading(group.day, now)}</h3>
          <ul className="flex flex-col gap-1.5">
            {group.items.map((m) => (
              <li key={m.id}>
                <MatchRow match={m} now={now} {...flags(m)} />
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
