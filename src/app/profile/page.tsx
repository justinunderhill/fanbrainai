import Link from 'next/link';
import { Flame, RefreshCw, ShieldCheck, Sparkles } from 'lucide-react';
import { GenerateProfileButton } from '@/components/GenerateProfileButton';
import { ShareProfileButton } from '@/components/ShareProfileButton';
import { FanProfileTraits } from '@/components/FanProfileTraits';
import { NextActionCard } from '@/components/NextActionCard';
import { NotificationSettings } from '@/components/NotificationSettings';
import { ProfileProgression } from '@/components/ProfileProgression';
import { RoundStreakCard } from '@/components/RoundStreakCard';
import { SetupNotice } from '@/components/SetupNotice';
import { getActiveCompetitions } from '@/lib/data/public';
import { buildNextAction, fetchNextUnpredictedMatch } from '@/lib/next-action';
import { summarizeRecentPicks } from '@/lib/profile-progression';
import { fetchRoundStreak } from '@/lib/round-streak';
import { currentStreak } from '@/lib/scoring';
import { getAuthUserId } from '@/lib/supabase/auth';
import { hasSupabasePublicEnv } from '@/lib/supabase/config';
import { fetchAllPages } from '@/lib/supabase/queries';
import { createClient } from '@/lib/supabase/server';
import type { MatchStatus, Prediction } from '@/lib/types';

// created_at isn't on the shared Prediction type, so type the query result locally.
type ProfilePrediction = Pick<Prediction, 'match_id' | 'points_awarded' | 'prediction_style'> & {
  created_at: string;
  match: { status: MatchStatus; kickoff_time: string; competition_id: string };
};

export default async function ProfilePage() {
  if (!hasSupabasePublicEnv()) {
    return <SetupNotice />;
  }

  const supabase = await createClient();
  const userId = await getAuthUserId(supabase);

  if (!userId) {
    return (
      <div className="mx-auto max-w-xl rounded-3xl bg-pitch-800 p-6">
        <p className="text-sm font-semibold text-pitch-300">Your fan identity</p>
        <h1 className="mt-1 font-display text-5xl font-extrabold uppercase leading-none">Profile</h1>
        <p className="mt-3 text-pitch-200">Sign in and make five predictions to unlock your AI fan personality.</p>
        <Link href="/auth?next=/profile" className="btn btn-primary mt-5 px-6 py-3">Sign in</Link>
      </div>
    );
  }

  // None of these depend on each other — only on the user id resolved above.
  // Each pick carries the bits of its match the streak and next action need,
  // instead of fetching every match in the database.
  const [{ data: profile }, { data: userRow }, predictions, activeCompetitions, nextMatch, roundStreak] = await Promise.all([
    supabase.from('fan_profiles').select('*').eq('user_id', userId).maybeSingle(),
    supabase.from('users').select('display_name').eq('id', userId).maybeSingle(),
    fetchAllPages<ProfilePrediction>((from, to) =>
      supabase
        .from('predictions')
        .select('match_id, points_awarded, prediction_style, created_at, match:matches!inner(status, kickoff_time, competition_id)')
        .eq('user_id', userId)
        .order('match_id')
        .range(from, to)
        .overrideTypes<ProfilePrediction[], { merge: false }>(),
    ).catch((error) => {
      console.error('profile predictions failed', error);
      return [] as ProfilePrediction[];
    }),
    getActiveCompetitions(),
    fetchNextUnpredictedMatch(supabase),
    fetchRoundStreak(supabase, userId),
  ]);
  const nextAction = buildNextAction({
    signedIn: true,
    predictionCount: predictions.length,
    pendingCount: predictions.filter((p) => p.match.status !== 'final').length,
    nextMatch,
    hasProfile: Boolean(profile),
  });

  // Prediction streak, scoped to active competitions like the default
  // leaderboard — otherwise a run that includes an archived tournament (e.g.
  // WC2026) would read differently here than the points total on the board.
  const activeCompetitionIds = new Set(activeCompetitions.map((c) => c.id));
  const streak = currentStreak(
    predictions
      .filter((p) => p.match.status === 'final' && activeCompetitionIds.has(p.match.competition_id))
      .map((p) => ({ prediction: p, match: p.match })),
  );

  // Picks made after the profile was last generated, summarised by trait lean. Drives the
  // post-unlock progression panel; null until a profile exists.
  const recentLean = profile
    ? summarizeRecentPicks(
        predictions
          .filter((p) => new Date(p.created_at).getTime() > new Date(profile.updated_at).getTime())
          .map((p) => p.prediction_style),
      )
    : null;

  return (
    <div className="mx-auto flex max-w-xl flex-col gap-4">
      <div>
        <p className="text-sm font-semibold text-pitch-300">{userRow?.display_name ?? 'Your fan identity'}</p>
        <h1 className="mt-1 font-display text-5xl font-extrabold uppercase leading-none">Profile</h1>
        {streak.current >= 2 && (
          <p className="mt-3 inline-flex items-center gap-2 rounded-full bg-gold px-3 py-1.5 text-sm font-bold text-ink">
            <Flame size={16} aria-hidden="true" /> {streak.current} right results in a row
            {streak.best > streak.current && <span className="opacity-75">· best {streak.best}</span>}
          </p>
        )}
      </div>

      <RoundStreakCard streak={roundStreak} />

      {!profile ? (
        <section className="rounded-3xl bg-pitch-800 p-5">
          <Sparkles className="mb-3 text-gold" size={26} aria-hidden="true" />
          <h2 className="font-display text-3xl font-extrabold uppercase leading-none">Personality pending</h2>
          <p className="mt-2 text-pitch-200">
            Your AI fan type is built from how you predict, not who you are. Make five picks, then generate it.
          </p>
          <GenerateProfileButton userId={userId} displayName={userRow?.display_name} />
        </section>
      ) : (
        <>
          <section className="rounded-3xl bg-pitch-800 p-5">
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="text-xs font-extrabold uppercase tracking-wide text-gold">Your AI fan type</p>
                <h2 className="mt-1 font-display text-4xl font-extrabold uppercase leading-none">{profile.personality_type}</h2>
              </div>
              <span className="rounded-2xl bg-pitch-700 p-3 text-gold">
                <ShieldCheck size={26} aria-hidden="true" />
              </span>
            </div>
            <p className="mt-3 text-chalk">{profile.summary}</p>
            <ShareProfileButton token={profile.share_token} personalityType={profile.personality_type} />
            <div className="mt-4 rounded-2xl bg-pitch-700 p-4">
              <p className="flex items-center gap-2 text-sm font-bold text-pitch-200">
                <RefreshCw size={15} className="text-gold" aria-hidden="true" />
                Made more picks since this was generated?
              </p>
              <GenerateProfileButton userId={userId} displayName={userRow?.display_name} hasProfile />
            </div>
          </section>
          <FanProfileTraits scores={profile} />
          {recentLean && <ProfileProgression lean={recentLean} />}
        </>
      )}

      <NextActionCard action={nextAction} />

      <h2 className="mt-2 font-display text-2xl font-extrabold uppercase leading-none">Settings</h2>
      <Link href="/clubs" className="flex min-h-16 items-center justify-between gap-3 rounded-3xl bg-pitch-800 px-5 py-4 hover:bg-pitch-700">
        <span>
          <span className="block font-bold">Your clubs</span>
          <span className="block text-sm text-pitch-300">Pick or change your PSL and Premier League clubs.</span>
        </span>
        <span className="text-sm font-bold text-gold">Change</span>
      </Link>
      <NotificationSettings />
    </div>
  );
}
