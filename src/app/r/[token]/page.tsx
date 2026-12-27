import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { cache } from 'react';
import { TeamBadge } from '@/components/TeamBadge';
import { createAdminClient } from '@/lib/supabase/admin';
import { pointsBadge } from '@/lib/scoring';
import { MATCH_WITH_TEAMS_SELECT } from '@/lib/supabase/queries';
import { advancingTeam, stageLabel } from '@/lib/utils';
import type { MatchWithTeams, Prediction } from '@/lib/types';

type SharedPrediction = {
  prediction: Pick<
    Prediction,
    'predicted_home_score' | 'predicted_away_score' | 'predicted_winner_team_id' | 'prediction_style' | 'points_awarded' | 'ai_debrief'
  >;
  match: MatchWithTeams;
  displayName: string;
};

// Public, unlisted page. The token is an unguessable UUID read via the service-role
// admin client, so owner-only RLS is untouched. Only a single settled pick is ever
// exposed — never the user's other predictions, email, or user_id (beyond the
// internal display-name lookup). Mirrors the fan-profile share loop at /p/[token].
// Wrapped in cache() so generateMetadata and the page share one lookup per request.
// One query: the pick with its match and the fan's display name embedded.
const getSharedPrediction = cache(async (token: string): Promise<SharedPrediction | null> => {
  const supabase = createAdminClient();
  const { data } = await supabase
    .from('predictions')
    .select(
      'predicted_home_score, predicted_away_score, predicted_winner_team_id, prediction_style, points_awarded, ai_debrief, ' +
        `match:matches(${MATCH_WITH_TEAMS_SELECT}), user:users(display_name)`,
    )
    .eq('share_token', token)
    .maybeSingle();

  const row = data as
    | (SharedPrediction['prediction'] & { match: MatchWithTeams | null; user: { display_name: string | null } | null })
    | null;

  // Only settled picks are shareable — there's nothing to brag about until the
  // final whistle, and the card depends on the actual scoreline.
  if (!row || !row.match || row.match.status !== 'final') return null;

  const { match, user, ...prediction } = row;
  return {
    prediction,
    match,
    displayName: user?.display_name?.trim() || 'A FanBrain fan',
  };
});

export async function generateMetadata({ params }: { params: Promise<{ token: string }> }): Promise<Metadata> {
  const { token } = await params;
  const result = await getSharedPrediction(token);

  if (!result) {
    return { title: 'Prediction not found · FanBrain AI' };
  }

  const { prediction, match, displayName } = result;
  const title = `${displayName} called ${match.home_team.name} ${prediction.predicted_home_score}–${prediction.predicted_away_score} ${match.away_team.name} · FanBrain`;
  const description =
    prediction.ai_debrief ??
    `${match.home_team.name} ${match.home_score}–${match.away_score} ${match.away_team.name}. See how the call held up on FanBrain.`;
  const image = { url: `/r/${token}/og`, width: 1200, height: 630, alt: 'FanBrain prediction result' };
  // Relative URLs resolve against metadataBase (NEXT_PUBLIC_SITE_URL) into absolute links.
  const path = `/r/${token}`;

  return {
    title,
    description,
    alternates: { canonical: path },
    openGraph: { title, description, type: 'article', url: path, images: [image] },
    twitter: { card: 'summary_large_image', title, description, images: [image] },
  };
}

export default async function SharedPredictionPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const result = await getSharedPrediction(token);

  if (!result) notFound();

  const { prediction, match, displayName } = result;
  const badge = pointsBadge(prediction.points_awarded);

  const advance = advancingTeam(prediction.predicted_winner_team_id, match);
  const stage = stageLabel(match.stage);
  const sides = [
    { team: match.home_team, score: match.home_score },
    { team: match.away_team, score: match.away_score },
  ];

  return (
    <div className="mx-auto flex max-w-xl flex-col gap-4">
      <div>
        <p className="text-sm font-semibold text-pitch-300">Prediction result{stage ? ` · ${stage}` : ''}</p>
        <h1 className="mt-1 break-words font-display text-5xl font-extrabold uppercase leading-none">{displayName}&rsquo;s call</h1>
      </div>

      <section className="rounded-3xl bg-pitch-800 p-5">
        <p className="text-xs font-extrabold uppercase tracking-wide text-pitch-300">Full time</p>
        <div className="mt-3 flex flex-col gap-2">
          {sides.map(({ team, score }) => (
            <div key={team.id} className="flex items-center gap-3">
              <TeamBadge team={team} size="sm" />
              <span className="min-w-0 flex-1 truncate text-lg font-bold">{team.name}</span>
              <span className="font-display text-4xl font-extrabold tabular-nums leading-none">{score ?? 0}</span>
            </div>
          ))}
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-3 rounded-2xl bg-pitch-950 p-4">
          <div>
            <p className="text-xs font-extrabold uppercase tracking-wide text-pitch-300">{displayName} called</p>
            <p className="font-display text-4xl font-extrabold tabular-nums leading-none text-gold">
              {prediction.predicted_home_score}-{prediction.predicted_away_score}
            </p>
            {advance && <p className="mt-1 text-sm font-bold text-pitch-200">{advance.name} to go through</p>}
          </div>
          <span className={`ml-auto rounded-full border px-4 py-2 text-sm font-bold ${badge.cls}`}>{badge.label}</span>
        </div>

        {prediction.ai_debrief && (
          <div className="mt-4 rounded-2xl bg-pitch-700 p-4">
            <p className="text-xs font-extrabold uppercase tracking-wide text-gold">AI debrief</p>
            <p className="mt-1 text-chalk">{prediction.ai_debrief}</p>
          </div>
        )}
      </section>

      <section className="rounded-3xl bg-pitch-800 p-6 text-center">
        <h2 className="font-display text-3xl font-extrabold uppercase leading-none">Think you can call it better?</h2>
        <p className="mx-auto mt-2 max-w-sm text-pitch-200">Pick six matches a week, climb the tables with your mates, and try to beat the Brain. Free, no betting.</p>
        <div className="mt-5 flex flex-col items-center gap-2">
          <Link href="/auth?mode=signup&next=/six" className="btn btn-primary px-6 py-3">
            Join free
          </Link>
          <Link href="/" className="inline-flex min-h-11 items-center text-sm font-bold text-pitch-200 hover:text-chalk">
            Have a look first
          </Link>
        </div>
      </section>
    </div>
  );
}
