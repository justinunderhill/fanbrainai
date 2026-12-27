import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { ClubPicker } from '@/components/ClubPicker';
import { SetupNotice } from '@/components/SetupNotice';
import type { ClubLeague } from '@/lib/clubs';
import { getLeagueClubs } from '@/lib/data/public';
import { getAuthUserId } from '@/lib/supabase/auth';
import { hasSupabasePublicEnv } from '@/lib/supabase/config';
import { createClient } from '@/lib/supabase/server';

export const metadata: Metadata = {
  title: 'Pick your club · FanBrain AI',
  description: 'Pick your PSL and Premier League clubs.',
};

function safeNext(next: string | undefined, fallback: string) {
  return next && next.startsWith('/') && !next.startsWith('//') ? next : fallback;
}

export default async function ClubsPage({ searchParams }: { searchParams: Promise<{ welcome?: string; next?: string }> }) {
  if (!hasSupabasePublicEnv()) return <SetupNotice />;

  const supabase = await createClient();
  const [{ welcome: welcomeParam, next }, userId, leagues] = await Promise.all([
    searchParams,
    getAuthUserId(supabase),
    getLeagueClubs(),
  ]);
  const welcome = welcomeParam === '1';
  const nextHref = safeNext(next, welcome ? '/six' : '/profile');

  if (!userId) {
    const back = `/clubs${welcome ? `?welcome=1&next=${encodeURIComponent(nextHref)}` : ''}`;
    redirect(`/auth?next=${encodeURIComponent(back)}`);
  }

  const { data } = await supabase.from('user_clubs').select('league, team_id').eq('user_id', userId);
  const initial: Partial<Record<ClubLeague, string>> = {};
  for (const row of (data ?? []) as { league: ClubLeague; team_id: string }[]) initial[row.league] = row.team_id;

  return (
    <div className="-mx-4 -mt-8 min-h-screen bg-pitch-900 px-4 pb-8 pt-6 text-chalk sm:mx-0 sm:mt-0 sm:rounded-[2rem] sm:px-6">
      <div className="mx-auto max-w-xl">
        <p className="text-sm font-semibold text-pitch-300">{welcome ? 'Step 2 of 3' : 'Your clubs'}</p>
        <h1 className="mt-1 font-display text-5xl font-extrabold uppercase leading-none">Who do you support?</h1>
        <p className="mt-2 text-pitch-200">
          Pick one club in each league, or just one. We&apos;ll flag your club&apos;s match every round.
        </p>
      </div>
      <div className="mt-4">
        {leagues.length === 0 ? (
          <p className="mx-auto max-w-xl rounded-3xl bg-pitch-800 p-6 text-center text-pitch-200">
            Clubs are loading. Please try again in a minute.
          </p>
        ) : (
          <ClubPicker leagues={leagues} initial={initial} nextHref={nextHref} welcome={welcome} />
        )}
      </div>
    </div>
  );
}
