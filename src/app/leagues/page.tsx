import type { Metadata } from 'next';
import Link from 'next/link';
import { ChevronRight, Trophy } from 'lucide-react';
import { CreateLeagueForm } from '@/components/CreateLeagueForm';
import { SetupNotice } from '@/components/SetupNotice';
import { getCompetitions } from '@/lib/data/public';
import { getAuthUserId } from '@/lib/supabase/auth';
import { hasSupabasePublicEnv } from '@/lib/supabase/config';
import { createClient } from '@/lib/supabase/server';

const title = 'Private leagues · FanBrain AI';
const description = 'Create a private football prediction league and compete with your friends.';

export const metadata: Metadata = {
  title,
  description,
  alternates: { canonical: '/leagues' },
};

type LeagueRow = {
  id: string;
  name: string;
  owner_id: string;
  invite_code: string;
  created_at: string;
  competition_id: string | null;
};

export default async function LeaguesPage() {
  if (!hasSupabasePublicEnv()) {
    return <SetupNotice />;
  }

  const supabase = await createClient();
  const userId = await getAuthUserId(supabase);

  if (!userId) {
    return (
      <div className="mx-auto max-w-xl rounded-3xl bg-pitch-800 p-6">
        <h1 className="font-display text-4xl font-extrabold uppercase leading-none">Private leagues</h1>
        <p className="mt-3 text-pitch-200">Sign in to create a league and compete with your friends.</p>
        <Link href="/auth?next=/leagues" className="btn btn-primary mt-5 px-6 py-3">Sign in</Link>
      </div>
    );
  }

  // RLS scopes this to leagues the user is a member of.
  const [leagueResult, competitions] = await Promise.all([
    supabase
      .from('leagues')
      .select('id, name, owner_id, invite_code, created_at, competition_id')
      .order('created_at', { ascending: false }),
    getCompetitions(),
  ]);
  const leagues = (leagueResult.data ?? []) as LeagueRow[];
  const competitionNameById = new Map(competitions.map((c) => [c.id, c.name]));
  const currentUserId = userId;

  // Member counts for the leagues we can see (RLS lets members read co-members).
  const counts = new Map<string, number>();
  if (leagues.length) {
    const { data: members } = await supabase
      .from('league_members')
      .select('league_id')
      .in('league_id', leagues.map((l) => l.id));
    for (const row of members ?? []) {
      counts.set(row.league_id, (counts.get(row.league_id) ?? 0) + 1);
    }
  }

  return (
    <div className="mx-auto flex max-w-xl flex-col gap-4">
      <div>
        <p className="text-sm font-semibold text-pitch-300">Private leagues</p>
        <h1 className="mt-1 font-display text-5xl font-extrabold uppercase leading-none">Your leagues</h1>
        <p className="mt-2 text-pitch-200">Weekly, season and all-time tables for just your group. The Brain plays every league.</p>
      </div>

      <CreateLeagueForm competitions={competitions} />

      {leagues.length === 0 ? (
        <div className="rounded-3xl bg-pitch-800 p-6 text-center">
          <Trophy className="mx-auto text-gold" size={26} aria-hidden="true" />
          <p className="mt-3 font-bold">You&apos;re not in any leagues yet.</p>
          <p className="mt-1 text-sm text-pitch-300">Create one above, or open an invite link from a friend to join theirs.</p>
        </div>
      ) : (
        <div className="flex flex-col gap-1.5">
          {leagues.map((league) => (
            <Link
              key={league.id}
              href={`/leagues/${league.id}`}
              className="flex min-h-16 items-center justify-between gap-3 rounded-2xl bg-pitch-800 px-4 py-3 transition-colors hover:bg-pitch-700"
            >
              <div className="min-w-0">
                <h2 className="truncate font-display text-2xl font-extrabold uppercase leading-none">{league.name}</h2>
                <p className="mt-1 text-sm text-pitch-300">
                  {(counts.get(league.id) ?? 0)} {(counts.get(league.id) ?? 0) === 1 ? 'member' : 'members'}
                  {league.owner_id === currentUserId ? ' · you own this' : ''}
                  {league.competition_id && competitionNameById.has(league.competition_id)
                    ? ` · ${competitionNameById.get(league.competition_id)}`
                    : ''}
                </p>
              </div>
              <ChevronRight size={20} className="shrink-0 text-gold" aria-hidden="true" />
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
