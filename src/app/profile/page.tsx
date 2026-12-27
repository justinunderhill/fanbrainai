import Link from 'next/link';
import { BrainCircuit, Flame, RefreshCw, ShieldCheck, Sparkles } from 'lucide-react';
import { GenerateProfileButton } from '@/components/GenerateProfileButton';
import { ShareProfileButton } from '@/components/ShareProfileButton';
import { FanProfileTraits } from '@/components/FanProfileTraits';
import { NextActionCard } from '@/components/NextActionCard';
import { NotificationSettings } from '@/components/NotificationSettings';
import { ProfileProgression } from '@/components/ProfileProgression';
import { SetupNotice } from '@/components/SetupNotice';
import { getActiveCompetitions } from '@/lib/data/public';
import { buildNextAction, fetchNextUnpredictedMatch } from '@/lib/next-action';
import { summarizeRecentPicks } from '@/lib/profile-progression';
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
      <section className="stadium-hero relative overflow-hidden rounded-[2rem] border border-white/10 p-6 shadow-glow sm:p-8">
        <div className="pitch-lines pointer-events-none absolute inset-0 opacity-45" />
        <div className="relative max-w-2xl">
          <p className="mb-3 inline-flex items-center gap-2 rounded-full border border-emerald-300/35 bg-emerald-300/12 px-4 py-2 text-sm font-bold text-emerald-100">
            <BrainCircuit size={16} /> Fan identity
          </p>
          <h1 className="text-3xl font-black tracking-tight sm:text-5xl">Your FanBrain profile</h1>
          <p className="mt-3 text-gray-200">Sign in and make at least five predictions to unlock your AI fan personality.</p>
          <Link href="/auth?next=/profile" className="btn btn-primary mt-6 px-6 py-3">Sign in</Link>
        </div>
      </section>
    );
  }

  // None of these depend on each other — only on the user id resolved above.
  // Each pick carries the bits of its match the streak and next action need,
  // instead of fetching every match in the database.
  const [{ data: profile }, { data: userRow }, predictions, activeCompetitions, nextMatch] = await Promise.all([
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
    <div className="space-y-6">
      <section className="stadium-hero relative overflow-hidden rounded-[2rem] border border-white/10 p-6 shadow-glow sm:p-8">
        <div className="pitch-lines pointer-events-none absolute inset-0 opacity-45" />
        <div className="relative max-w-2xl">
          <p className="mb-3 inline-flex items-center gap-2 rounded-full border border-emerald-300/35 bg-emerald-300/12 px-4 py-2 text-sm font-bold text-emerald-100">
            <BrainCircuit size={16} /> Fan identity
          </p>
          <h1 className="text-3xl font-black tracking-tight sm:text-5xl">Your FanBrain profile</h1>
          <p className="mt-3 text-gray-200">A personality read built from your prediction behaviour, not personal attributes.</p>
          {streak.current >= 2 && (
            <p className="mt-4 inline-flex items-center gap-2 rounded-full border border-orange-400/40 bg-orange-400/12 px-4 py-2 text-sm font-bold text-orange-200">
              <Flame size={16} /> {streak.current} correct calls in a row
              {streak.best > streak.current && <span className="text-orange-100/70">· best {streak.best}</span>}
            </p>
          )}
        </div>
      </section>

      <NextActionCard action={nextAction} />

      <Link
        href="/clubs"
        className="flex items-center justify-between gap-3 rounded-3xl border border-white/10 bg-gray-950/45 px-5 py-4 hover:bg-white/[0.04]"
      >
        <span>
          <span className="block font-bold text-white">Your clubs</span>
          <span className="block text-sm text-gray-400">Pick or change your PSL and Premier League clubs.</span>
        </span>
        <span className="text-sm font-bold text-emerald-300">Change</span>
      </Link>

      <NotificationSettings />

      {!profile ? (
        <section className="card-gradient relative overflow-hidden rounded-3xl border border-white/10 p-6 shadow-glow">
          <span className="field-arc pointer-events-none absolute inset-x-5 top-0 h-20 opacity-60" />
          <div className="relative max-w-xl">
            <Sparkles className="mb-4 text-amber-200" size={28} />
            <h2 className="text-2xl font-black">Personality pending</h2>
            <p className="mt-3 text-gray-300">No AI profile yet. Reach five predictions, then generate your profile.</p>
          </div>
          <GenerateProfileButton userId={userId} displayName={userRow?.display_name} />
        </section>
      ) : (
        <>
        <section className="grid gap-4 lg:grid-cols-[1.1fr_0.9fr]">
          <div className="card-gradient relative overflow-hidden rounded-3xl border border-white/10 p-6 shadow-glow">
            <span className="field-arc pointer-events-none absolute inset-x-5 top-0 h-20 opacity-60" />
            <div className="relative">
              <div className="mb-5 flex items-start justify-between gap-4">
                <div>
                  <p className="text-xs font-black uppercase tracking-wide text-amber-200">AI fan type</p>
                  <h2 className="mt-2 text-3xl font-black text-white">{profile.personality_type}</h2>
                </div>
                <div className="rounded-3xl border border-emerald-300/30 bg-emerald-300/12 p-4 text-emerald-100">
                  <ShieldCheck size={28} />
                </div>
              </div>
              <p className="text-lg leading-8 text-gray-200">{profile.summary}</p>
              <ShareProfileButton token={profile.share_token} personalityType={profile.personality_type} />
              <div className="mt-6 rounded-3xl border border-white/10 bg-gray-950/50 p-4">
                <p className="flex items-center gap-2 text-sm font-bold text-gray-300">
                  <RefreshCw size={15} className="text-amber-200" />
                  Made more picks since this was generated?
                </p>
                <GenerateProfileButton userId={userId} displayName={userRow?.display_name} hasProfile />
              </div>
            </div>
          </div>

          <FanProfileTraits scores={profile} />
        </section>
        {recentLean && <ProfileProgression lean={recentLean} />}
        </>
      )}
    </div>
  );
}
