import type { Metadata } from 'next';
import Link from 'next/link';
import { SetupNotice } from '@/components/SetupNotice';
import { StandingsView } from '@/components/StandingsView';
import { getRounds, getSixTable } from '@/lib/data/public';
import { roundNumberAt } from '@/lib/rounds';
import { getAuthUserId } from '@/lib/supabase/auth';
import { hasSupabasePublicEnv } from '@/lib/supabase/config';
import { createClient } from '@/lib/supabase/server';
import { pickRound, rankWithMovement, roundDates, tableScope, type RankedRow } from '@/lib/tables';

export const metadata: Metadata = {
  title: 'Tables · FanBrain AI',
  description: 'Weekly Six tables: this round and the season. Can you beat the Brain?',
};

export default async function TablesPage({ searchParams }: { searchParams: Promise<{ view?: string; round?: string }> }) {
  if (!hasSupabasePublicEnv()) return <SetupNotice />;

  const supabase = await createClient();
  const [{ view: viewParam, round: roundParam }, userId, rounds] = await Promise.all([
    searchParams,
    getAuthUserId(supabase),
    getRounds(),
  ]);
  const view = viewParam === 'season' ? 'season' : 'round';
  // Server component: renders once per request, so reading the clock here is safe.
  // eslint-disable-next-line react-hooks/purity
  const now = Date.now();
  const current = roundNumberAt(now);
  const round = pickRound(rounds, current, now, roundParam);
  const scope = tableScope(view, round, rounds, now);

  let rows: RankedRow[] = [];
  if (scope) {
    const [nowRows, beforeRows] = await Promise.all([
      getSixTable(scope.from, scope.to, null),
      scope.lastResultAt ? getSixTable(scope.from, scope.to, scope.lastResultAt) : Promise.resolve(null),
    ]);
    rows = rankWithMovement(nowRows, beforeRows);
  }

  const prev = round ? rounds.find((r) => r.number === round.number - 1) : undefined;
  const next = round ? rounds.find((r) => r.number === round.number + 1 && Date.parse(r.startsAt) <= now) : undefined;

  const subtitle =
    view === 'season'
      ? `Season 2 · Rounds 1 to ${scope?.to ?? 1}`
      : round
        ? `Round ${round.number} · ${roundDates(round)}${round.number === current ? ' · resets Monday' : ''}`
        : 'Weekly Six';

  return (
    <div className="mx-auto max-w-xl">
      <p className="text-sm font-semibold text-pitch-300">{subtitle}</p>
      <h1 className="mt-1 font-display text-5xl font-extrabold uppercase leading-none">Tables</h1>
      <StandingsView
        view={view}
        rows={rows}
        userId={userId}
        tabs={[
          { label: 'This round', href: '/tables', active: view === 'round' },
          { label: 'Season', href: '/tables?view=season', active: view === 'season' },
          { label: 'All time', href: '/leaderboard', active: false },
        ]}
        roundNav={
          view === 'round'
            ? {
                prev: prev && { number: prev.number, href: `/tables?round=${prev.number}` },
                next: next && { number: next.number, href: `/tables?round=${next.number}` },
              }
            : undefined
        }
        empty={{ title: 'No results yet.', body: 'The table fills in as the Weekly Six matches finish.', cta: { label: 'Make your picks', href: '/six' } }}
        footer={
          <>
            Only Weekly Six picks count here. Every pick you make, Six or not, counts on the{' '}
            <Link href="/leaderboard" className="font-semibold text-gold underline-offset-2 hover:underline">
              all-time board
            </Link>
            . Got a group? <Link href="/leagues" className="font-semibold text-gold underline-offset-2 hover:underline">Start a private league</Link>.
          </>
        }
      />
    </div>
  );
}
