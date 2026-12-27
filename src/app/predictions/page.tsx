import type { Metadata } from 'next';
import Link from 'next/link';
import { NextActionCard } from '@/components/NextActionCard';
import { PredictionRow } from '@/components/PredictionRow';
import { SetupNotice } from '@/components/SetupNotice';
import { getCompetitions } from '@/lib/data/public';
import { buildNextAction, fetchNextUnpredictedMatch } from '@/lib/next-action';
import { getAuthUserId } from '@/lib/supabase/auth';
import { hasSupabasePublicEnv } from '@/lib/supabase/config';
import { fetchAllPages, MATCH_WITH_TEAMS_SELECT } from '@/lib/supabase/queries';
import { createClient } from '@/lib/supabase/server';
import type { MatchWithTeams, Prediction } from '@/lib/types';
import { competitionLabel, dayHeading, groupByDay } from '@/lib/utils';

export const metadata: Metadata = {
  title: 'My picks · FanBrain AI',
  robots: { index: false },
};

/** Results shown before "Show all": the newest ones, which are the ones people look at. */
const RESULTS_SHOWN = 30;

export default async function PredictionsPage({ searchParams }: { searchParams: Promise<{ all?: string }> }) {
  if (!hasSupabasePublicEnv()) return <SetupNotice />;

  const supabase = await createClient();
  const [userId, { all }, competitions] = await Promise.all([getAuthUserId(supabase), searchParams, getCompetitions()]);

  if (!userId) {
    return (
      <div className="mx-auto max-w-xl rounded-3xl bg-pitch-800 p-6">
        <h1 className="font-display text-4xl font-extrabold uppercase leading-none">My picks</h1>
        <p className="mt-3 text-pitch-200">Sign in to see and edit the predictions you&apos;ve made.</p>
        <Link href="/auth?next=/predictions" className="btn btn-primary mt-5 px-6 py-3">Sign in</Link>
      </div>
    );
  }

  // The user's picks with their matches embedded: one query, and only the matches this user predicted.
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

  // Server component: renders once per request, so reading the clock here is safe.
  // eslint-disable-next-line react-hooks/purity
  const now = Date.now();
  const rows = predictions
    .filter((row) => row.match)
    .map(({ match, ...prediction }) => ({ prediction: prediction as Prediction, match: match! }));
  const labels = new Map(competitions.map((c) => [c.id, competitionLabel(c.code, c.name)]));
  const label = (m: MatchWithTeams) => labels.get(m.competition_id);

  // Only shown when there are no picks yet, so only then look up the next match.
  const nextAction =
    rows.length === 0
      ? buildNextAction({ signedIn: true, predictionCount: 0, pendingCount: 0, nextMatch: await fetchNextUnpredictedMatch(supabase) })
      : null;

  const byKickoff = (a: { match: MatchWithTeams }, b: { match: MatchWithTeams }) =>
    Date.parse(a.match.kickoff_time) - Date.parse(b.match.kickoff_time);
  const open = rows.filter((r) => r.match.status === 'scheduled' && Date.parse(r.match.kickoff_time) > now).sort(byKickoff);
  const waiting = rows.filter((r) => r.match.status !== 'final' && !open.includes(r)).sort(byKickoff);
  const results = rows.filter((r) => r.match.status === 'final').sort((a, b) => byKickoff(b, a));
  const shownResults = all === '1' ? results : results.slice(0, RESULTS_SHOWN);
  const points = results.reduce((sum, r) => sum + r.prediction.points_awarded + (r.prediction.bonus_points ?? 0), 0);

  return (
    <div className="mx-auto flex max-w-xl flex-col gap-6">
      <div>
        <p className="text-sm font-semibold text-pitch-300">
          {rows.length} {rows.length === 1 ? 'pick' : 'picks'} · {points} {points === 1 ? 'point' : 'points'}
        </p>
        <h1 className="mt-1 font-display text-5xl font-extrabold uppercase leading-none">My picks</h1>
      </div>

      {nextAction && <NextActionCard action={nextAction} />}

      {open.length > 0 && (
        <section>
          <h2 className="mb-2 font-display text-2xl font-extrabold uppercase leading-none">Still open</h2>
          <p className="mb-3 text-sm text-pitch-300">Change these any time before kickoff.</p>
          <div className="flex flex-col gap-1.5">
            {open.map(({ prediction, match }) => (
              <PredictionRow key={prediction.id} prediction={prediction} match={match} editable competition={label(match)} />
            ))}
          </div>
        </section>
      )}

      {waiting.length > 0 && (
        <section>
          <h2 className="mb-3 font-display text-2xl font-extrabold uppercase leading-none">Waiting for the result</h2>
          <div className="flex flex-col gap-1.5">
            {waiting.map(({ prediction, match }) => (
              <PredictionRow key={prediction.id} prediction={prediction} match={match} editable={false} competition={label(match)} />
            ))}
          </div>
        </section>
      )}

      {results.length > 0 && (
        <section>
          <h2 className="mb-3 font-display text-2xl font-extrabold uppercase leading-none">Results</h2>
          <div className="flex flex-col gap-5">
            {groupByDay(shownResults, (r) => r.match.kickoff_time).map((group) => (
              <div key={group.day}>
                <h3 className="mb-2 text-sm font-extrabold uppercase tracking-wide text-pitch-300">{dayHeading(group.day, now)}</h3>
                <div className="flex flex-col gap-1.5">
                  {group.items.map(({ prediction, match }) => (
                    <PredictionRow key={prediction.id} prediction={prediction} match={match} editable={false} competition={label(match)} />
                  ))}
                </div>
              </div>
            ))}
          </div>
          {shownResults.length < results.length && (
            <Link
              href="/predictions?all=1"
              className="mt-4 flex min-h-12 items-center justify-center rounded-2xl bg-pitch-800 font-bold text-gold hover:bg-pitch-700"
            >
              Show all {results.length} results
            </Link>
          )}
        </section>
      )}
    </div>
  );
}
