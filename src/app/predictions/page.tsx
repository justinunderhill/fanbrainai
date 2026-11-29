import Link from 'next/link';
import { NextActionCard } from '@/components/NextActionCard';
import { PredictionRow } from '@/components/PredictionRow';
import { SetupNotice } from '@/components/SetupNotice';
import { buildNextAction, fetchNextUnpredictedMatch } from '@/lib/next-action';
import { getAuthUserId } from '@/lib/supabase/auth';
import { hasSupabasePublicEnv } from '@/lib/supabase/config';
import { fetchAllPages, MATCH_WITH_TEAMS_SELECT } from '@/lib/supabase/queries';
import { createClient } from '@/lib/supabase/server';
import type { MatchWithTeams, Prediction } from '@/lib/types';

export default async function PredictionsPage() {
  if (!hasSupabasePublicEnv()) {
    return <SetupNotice />;
  }

  const supabase = await createClient();
  const userId = await getAuthUserId(supabase);

  if (!userId) {
    return (
      <div className="rounded-3xl border border-white/10 bg-white/[0.03] p-6">
        <h1 className="text-3xl font-black">Your picks</h1>
        <p className="mt-3 text-gray-300">Sign in to see and edit the predictions you&apos;ve made.</p>
        <Link href="/auth?next=/predictions" className="btn btn-primary mt-5 px-6 py-3">Sign in</Link>
      </div>
    );
  }

  // The user's picks with their matches embedded: one query, and only the
  // matches this user actually predicted.
  const predictions = await fetchAllPages<Prediction & { match: MatchWithTeams | null }>((from, to) =>
    supabase
      .from('predictions')
      .select(`*, match:matches(${MATCH_WITH_TEAMS_SELECT})`)
      .eq('user_id', userId)
      .order('id')
      .range(from, to),
  ).catch((error) => {
    console.error('predictions page failed', error);
    return [];
  });

  // Pair each prediction with its match, then order: upcoming (still editable)
  // first by soonest kickoff, then everything else by most recent kickoff.
  // Server component: renders once per request, so reading the clock here is safe.
  // eslint-disable-next-line react-hooks/purity
  const now = Date.now();
  const rows = predictions
    .filter((row) => row.match)
    .map(({ match, ...prediction }) => ({ prediction: prediction as Prediction, match: match! }));

  // Only shown when there are no picks yet, so only then look up the next match.
  const nextAction = rows.length === 0
    ? buildNextAction({
        signedIn: true,
        predictionCount: 0,
        pendingCount: 0,
        nextMatch: await fetchNextUnpredictedMatch(supabase),
      })
    : null;

  const upcoming = rows
    .filter((r) => r.match.status === 'scheduled' && new Date(r.match.kickoff_time).getTime() > now)
    .sort((a, b) => new Date(a.match.kickoff_time).getTime() - new Date(b.match.kickoff_time).getTime());
  const past = rows
    .filter((r) => !(r.match.status === 'scheduled' && new Date(r.match.kickoff_time).getTime() > now))
    .sort((a, b) => new Date(b.match.kickoff_time).getTime() - new Date(a.match.kickoff_time).getTime());

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-3xl font-black">Your picks</h1>
        <p className="mt-2 text-gray-400">Everything you&apos;ve called. Edit anything that hasn&apos;t kicked off yet.</p>
      </div>

      {nextAction ? (
        <NextActionCard action={nextAction} />
      ) : (
        <div className="space-y-8">
          {upcoming.length > 0 && (
            <section className="space-y-4">
              <h2 className="text-sm font-bold uppercase tracking-wide text-gray-400">Upcoming · editable</h2>
              {upcoming.map(({ prediction, match }) => (
                <PredictionRow key={prediction.id} prediction={prediction} match={match} editable />
              ))}
            </section>
          )}
          {past.length > 0 && (
            <section className="space-y-4">
              <h2 className="text-sm font-bold uppercase tracking-wide text-gray-400">
                Locked &amp; settled
                <span className="ml-2 text-gray-600">{past.length}</span>
              </h2>
              <div className="grid items-start gap-4 lg:grid-cols-2">
                {past.map(({ prediction, match }) => (
                  <PredictionRow key={prediction.id} prediction={prediction} match={match} editable={false} />
                ))}
              </div>
            </section>
          )}
        </div>
      )}
    </div>
  );
}
