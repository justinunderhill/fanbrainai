import Link from 'next/link';
import { MatchDayList, MatchRow, type RowFlags } from '@/components/MatchRow';
import { RefreshResults } from '@/components/MatchUpdates';
import type { MatchWithTeams } from '@/lib/types';

type View = 'upcoming' | 'completed';

/**
 * Upcoming/Completed switch and the day-grouped match list. The page fetches
 * and windows the matches (next or last two weeks unless ?range=all), so this
 * only renders what it's given; switching tabs is a real navigation.
 */
export function MatchesBrowser({
  matches,
  postponed,
  hiddenCount,
  view,
  upcomingCount,
  completedCount,
  competitionCode,
  flags,
  now,
}: {
  matches: MatchWithTeams[];
  postponed: MatchWithTeams[];
  /** Matches outside the default two-week window, reachable with ?range=all. */
  hiddenCount: number;
  view: View;
  upcomingCount: number;
  completedCount: number;
  competitionCode: string | null;
  flags: Record<string, RowFlags>;
  now: number;
}) {
  function href(nextView: View, all = false) {
    const params = new URLSearchParams();
    if (competitionCode) params.set('competition', competitionCode);
    if (nextView === 'completed') params.set('view', 'completed');
    if (all) params.set('range', 'all');
    const query = params.toString();
    return query ? `/matches?${query}` : '/matches';
  }
  const flagsFor = (m: MatchWithTeams) => flags[m.id] ?? {};

  return (
    <div className="flex flex-col gap-5">
      <div className="flex items-center justify-between gap-2 sm:gap-3">
        <nav aria-label="Which matches" className="grid flex-1 grid-cols-2 gap-1 rounded-2xl bg-pitch-800 p-1 sm:max-w-xs">
          <TabLink href={href('upcoming')} active={view === 'upcoming'} count={upcomingCount}>
            Upcoming
          </TabLink>
          <TabLink href={href('completed')} active={view === 'completed'} count={completedCount}>
            Results
          </TabLink>
        </nav>
        <RefreshResults />
      </div>

      {matches.length === 0 && postponed.length === 0 ? (
        <p className="rounded-3xl bg-pitch-800 p-6 text-center text-pitch-200">
          {view === 'upcoming'
            ? 'No upcoming matches right now. The Results tab has the latest scores.'
            : 'No results yet. Finished matches show up here.'}
        </p>
      ) : (
        <MatchDayList matches={matches} flags={flagsFor} now={now} />
      )}

      {hiddenCount > 0 && (
        <Link
          href={href(view, true)}
          className="flex min-h-12 items-center justify-center rounded-2xl bg-pitch-800 font-bold text-gold hover:bg-pitch-700"
        >
          {view === 'upcoming' ? `Show ${hiddenCount} later fixtures` : `Show ${hiddenCount} older results`}
        </Link>
      )}

      {postponed.length > 0 && (
        <section aria-label="Postponed">
          <h3 className="text-sm font-extrabold uppercase tracking-wide text-pitch-300">Postponed</h3>
          <p className="mb-2 text-sm text-pitch-300">New dates to come. They&apos;ll move up the list once rescheduled.</p>
          <ul className="flex flex-col gap-1.5">
            {postponed.map((m) => (
              <li key={m.id}>
                <MatchRow match={m} now={now} {...flagsFor(m)} />
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

function TabLink({
  href,
  active,
  count,
  children,
}: {
  href: string;
  active: boolean;
  count: number;
  children: React.ReactNode;
}) {
  return (
    <Link
      href={href}
      aria-current={active ? 'page' : undefined}
      className={`flex min-h-11 items-center justify-center gap-1.5 rounded-xl text-sm font-bold transition-colors ${
        active ? 'bg-gold text-ink' : 'text-pitch-200 hover:text-chalk'
      }`}
    >
      {children}
      <span className={`rounded-full px-1.5 py-0.5 text-xs tabular-nums sm:px-2 ${active ? 'bg-ink/15' : 'bg-pitch-700 text-pitch-300'}`}>{count}</span>
    </Link>
  );
}
