import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ArrowLeft } from 'lucide-react';
import { InviteLink } from '@/components/InviteLink';
import { LeagueActions } from '@/components/LeagueActions';
import { SetupNotice } from '@/components/SetupNotice';
import { StandingsView } from '@/components/StandingsView';
import { TransferOwnership } from '@/components/TransferOwnership';
import { getRounds } from '@/lib/data/public';
import { roundNumberAt } from '@/lib/rounds';
import { getAuthUserId } from '@/lib/supabase/auth';
import { hasSupabasePublicEnv } from '@/lib/supabase/config';
import { createClient } from '@/lib/supabase/server';
import {
  fromLeaderboard,
  pickRound,
  rankWithMovement,
  roundDates,
  tableScope,
  type RankedRow,
  type SixTableRow,
  type TableView,
} from '@/lib/tables';

export const metadata: Metadata = {
  title: 'League · FanBrain AI',
  robots: { index: false },
};

type LeagueRow = { id: string; name: string; owner_id: string; invite_code: string; competition_id: string | null };
type StandingRow = {
  user_id: string;
  display_name: string | null;
  total_points: number;
  exact_scores: number;
  correct_outcomes: number;
  total_predictions: number;
};

export default async function LeagueDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ view?: string; round?: string }>;
}) {
  if (!hasSupabasePublicEnv()) return <SetupNotice />;

  const [{ id }, { view: viewParam, round: roundParam }] = await Promise.all([params, searchParams]);
  const supabase = await createClient();
  const userId = await getAuthUserId(supabase);

  if (!userId) {
    return (
      <div className="mx-auto max-w-xl rounded-3xl bg-pitch-800 p-6">
        <h1 className="font-display text-4xl font-extrabold uppercase leading-none">League</h1>
        <p className="mt-3 text-pitch-200">Sign in to view this league.</p>
        <Link href={`/auth?next=/leagues/${id}`} className="btn btn-primary mt-5 px-6 py-3">Sign in</Link>
      </div>
    );
  }

  // RLS only returns the league row to members. The all-time standings also
  // list every member, which the owner's transfer control needs on any tab.
  const [leagueResult, standingsResult, rounds] = await Promise.all([
    supabase
      .from('leagues')
      .select('id, name, owner_id, invite_code, competition_id, competitions(name)')
      .eq('id', id)
      .maybeSingle(),
    supabase.rpc('league_leaderboard', { p_league: id }),
    getRounds(),
  ]);
  const league = leagueResult.data as (LeagueRow & { competitions: { name: string } | null }) | null;
  if (!league) notFound();
  const competitionName = league.competitions?.name ?? null;
  // A league tied to one competition opens on its all-time board, as it always
  // has; the Weekly Six tabs mix competitions, so they're one tap away instead.
  const view: TableView =
    viewParam === 'season' || viewParam === 'all' || viewParam === 'round'
      ? viewParam
      : league.competition_id
        ? 'all'
        : 'round';
  const members = (standingsResult.data ?? []) as StandingRow[];
  const isOwner = league.owner_id === userId;

  // Server component: renders once per request, so reading the clock here is safe.
  // eslint-disable-next-line react-hooks/purity
  const now = Date.now();
  const current = roundNumberAt(now);
  const round = pickRound(rounds, current, now, roundParam);

  let rows: RankedRow[];
  let subtitle: string;
  if (view === 'all') {
    rows = fromLeaderboard(members);
    subtitle = `All time · every pick${competitionName ? ` in the ${competitionName}` : ''}`;
  } else {
    // Weekly Six tables limited to this league's members (the database checks membership).
    const scope = tableScope(view, round, rounds, now);
    rows = [];
    if (scope) {
      const table = (before: string | null) =>
        supabase.rpc('six_table', { p_from: scope.from, p_to: scope.to, p_before: before, p_league: id });
      const [nowResult, beforeResult] = await Promise.all([
        table(null),
        scope.lastResultAt ? table(scope.lastResultAt) : Promise.resolve(null),
      ]);
      rows = rankWithMovement((nowResult.data ?? []) as SixTableRow[], beforeResult ? ((beforeResult.data ?? []) as SixTableRow[]) : null);
    }
    subtitle =
      view === 'season'
        ? `Season 2 · Rounds 1 to ${scope?.to ?? 1}`
        : round
          ? `Round ${round.number} · ${roundDates(round)}`
          : 'Weekly Six';
  }

  const base = `/leagues/${league.id}`;
  const prev = round ? rounds.find((r) => r.number === round.number - 1) : undefined;
  const next = round ? rounds.find((r) => r.number === round.number + 1 && Date.parse(r.startsAt) <= now) : undefined;

  return (
    <div className="mx-auto max-w-xl">
      <Link href="/leagues" className="inline-flex min-h-11 items-center gap-2 text-sm font-bold text-pitch-300 hover:text-chalk">
        <ArrowLeft size={16} aria-hidden="true" /> All leagues
      </Link>
      <p className="text-sm font-semibold text-pitch-300">
        Private league · {members.length} {members.length === 1 ? 'member' : 'members'} · {subtitle}
      </p>
      <h1 className="mt-1 break-words font-display text-5xl font-extrabold uppercase leading-none">{league.name}</h1>

      <StandingsView
        view={view}
        rows={rows}
        userId={userId}
        tabs={[
          { label: 'This round', href: `${base}?view=round`, active: view === 'round' },
          { label: 'Season', href: `${base}?view=season`, active: view === 'season' },
          { label: 'All time', href: `${base}?view=all`, active: view === 'all' },
        ]}
        roundNav={
          view === 'round'
            ? {
                prev: prev && { number: prev.number, href: `${base}?view=round&round=${prev.number}` },
                next: next && { number: next.number, href: `${base}?view=round&round=${next.number}` },
              }
            : undefined
        }
        empty={
          view === 'all'
            ? { title: 'No points yet.', body: 'The board fills in once members’ picks are scored.', cta: { label: 'Predict a match', href: '/matches' } }
            : { title: 'No results yet.', body: 'This table fills in as the Weekly Six matches finish.', cta: { label: 'Make your picks', href: '/six' } }
        }
        footer={
          view === 'all'
            ? 'Every pick counts here, with the same scoring as the global board.'
            : 'Weekly Six picks only, for league members. The Brain plays every league.'
        }
      />

      <div className="mt-6 flex flex-col gap-4">
        <InviteLink inviteCode={league.invite_code} leagueName={league.name} />
        {isOwner && (
          <TransferOwnership
            leagueId={league.id}
            members={members.filter((row) => row.user_id !== userId).map((row) => ({ user_id: row.user_id, display_name: row.display_name }))}
          />
        )}
        <div className="space-y-2 pt-4">
          {isOwner && <p className="text-center text-xs text-pitch-300">You own this league. Deleting it removes it for everyone.</p>}
          <LeagueActions leagueId={league.id} isOwner={isOwner} />
        </div>
      </div>
    </div>
  );
}
