import { notFound } from 'next/navigation';
import { PredictionAuthGate } from '@/components/PredictionAuthGate';
import { SetupNotice } from '@/components/SetupNotice';
import { TeamBadge } from '@/components/TeamBadge';
import { TeamFormPanel } from '@/components/TeamForm';
import { RefreshResults } from '@/components/MatchUpdates';
import { getMatch, getTeamForm } from '@/lib/data/public';
import { fetchNextUnpredictedMatch } from '@/lib/next-action';
import { getAuthUserId } from '@/lib/supabase/auth';
import { hasSupabasePublicEnv } from '@/lib/supabase/config';
import { createClient } from '@/lib/supabase/server';
import { formatKickoff } from '@/lib/utils';
import type { MatchWithTeams, Prediction } from '@/lib/types';

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function getViewerData(matchId: string): Promise<{ initialPrediction: Prediction | null; nextMatch: MatchWithTeams | null }> {
  const supabase = await createClient();
  const userId = await getAuthUserId(supabase);
  if (!userId) return { initialPrediction: null, nextMatch: null };

  // The user's existing pick (RLS restricts this to their own row) so the form
  // can pre-fill for editing, plus the next match to keep the loop going.
  const [existingResult, nextMatch] = await Promise.all([
    supabase.from('predictions').select('*').eq('match_id', matchId).eq('user_id', userId).maybeSingle(),
    fetchNextUnpredictedMatch(supabase, matchId),
  ]);
  return { initialPrediction: (existingResult.data as Prediction | null) ?? null, nextMatch };
}

export default async function MatchDetailPage({ params }: { params: Promise<{ id: string }> }) {
  if (!hasSupabasePublicEnv()) {
    return <SetupNotice />;
  }

  const { id } = await params;
  // A malformed id can't match anything; skip the query (and its error log).
  if (!UUID_PATTERN.test(id)) notFound();
  const match = await getMatch(id);
  if (!match) notFound();

  // Recent form for both sides, drawn from completed matches already in our DB
  // (no extra API call). Shown above the prediction form so picks can be backed
  // by how each team has actually been playing.
  const [homeForm, awayForm, { initialPrediction, nextMatch }] = await Promise.all([
    getTeamForm(match.home_team.id),
    getTeamForm(match.away_team.id),
    getViewerData(id),
  ]);

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <section className="stadium-hero relative overflow-hidden rounded-[2rem] border border-white/10 p-6 shadow-glow">
        <div className="pitch-lines pointer-events-none absolute inset-0 opacity-45" />
        <div className="pointer-events-none absolute inset-x-0 bottom-0 h-24 bg-gradient-to-t from-emerald-400/16 to-transparent" />
        <div className="relative mb-5 flex items-center justify-between text-sm text-gray-300">
          <span className="font-bold">{match.stage}</span>
          <span className="rounded-full border border-amber-300/35 bg-amber-300/12 px-3 py-1 text-xs font-black uppercase tracking-wide text-amber-100">{match.status}</span>
        </div>
        <div className="relative grid grid-cols-[1fr_auto_1fr] items-center gap-4">
          <div className="min-w-0">
            <TeamBadge team={match.home_team} size="lg" />
            <h1 className="mt-3 truncate text-2xl font-black">{match.home_team.name}</h1>
          </div>
          <div className="rounded-3xl border border-white/10 bg-gray-950/60 px-3 py-3 text-xl font-black tabular-nums shadow-[0_0_30px_rgba(16,185,129,0.18)] backdrop-blur sm:px-5 sm:text-2xl">
            {match.status === 'final' || match.status === 'live'
              ? `${match.home_score ?? '–'} - ${match.away_score ?? '–'}`
              : 'vs'}
          </div>
          <div className="min-w-0 text-right">
            <div className="ml-auto w-fit">
              <TeamBadge team={match.away_team} size="lg" />
            </div>
            <h1 className="mt-3 truncate text-2xl font-black">{match.away_team.name}</h1>
          </div>
        </div>
        <p className="relative mt-6 text-gray-200">{formatKickoff(match.kickoff_time)}{match.venue ? ` · ${match.venue}` : ''}</p>
        <div className="relative mt-4"><RefreshResults /></div>
      </section>

      <TeamFormPanel
        homeTeam={match.home_team}
        awayTeam={match.away_team}
        homeForm={homeForm}
        awayForm={awayForm}
      />

      <PredictionAuthGate match={match} initialPrediction={initialPrediction} nextMatch={nextMatch} />
    </div>
  );
}
