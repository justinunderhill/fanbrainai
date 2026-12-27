import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { PredictionAuthGate } from '@/components/PredictionAuthGate';
import { SetupNotice } from '@/components/SetupNotice';
import { TeamBadge } from '@/components/TeamBadge';
import { TeamFormPanel } from '@/components/TeamForm';
import { RefreshResults } from '@/components/MatchUpdates';
import { getCompetitions, getMatch, getTeamForm } from '@/lib/data/public';
import { fetchNextUnpredictedMatch } from '@/lib/next-action';
import { getAuthUserId } from '@/lib/supabase/auth';
import { hasSupabasePublicEnv } from '@/lib/supabase/config';
import { createClient } from '@/lib/supabase/server';
import { competitionLabel, formatKickoff, kickoffTime, matchStateLabel, shortTeamName, stageLabel } from '@/lib/utils';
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

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params;
  if (!hasSupabasePublicEnv() || !UUID_PATTERN.test(id)) return { title: 'Match · FanBrain AI' };
  const match = await getMatch(id);
  if (!match) return { title: 'Match · FanBrain AI' };
  return {
    title: `${shortTeamName(match.home_team.name)} v ${shortTeamName(match.away_team.name)} · FanBrain AI`,
    description: `Predict ${match.home_team.name} v ${match.away_team.name} on FanBrain AI before kickoff.`,
  };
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

  const competition = (await getCompetitions()).find((c) => c.id === match.competition_id);
  const context = [competitionLabel(competition?.code, competition?.name), stageLabel(match.stage)].filter(Boolean).join(' · ');
  const started = match.status === 'final' || match.status === 'live';
  const status =
    match.status === 'live'
      ? 'Live'
      : match.status === 'final'
        ? 'Full time'
        : match.status === 'postponed'
          ? 'Postponed'
          : matchStateLabel(match);

  return (
    <div className="mx-auto flex max-w-2xl flex-col gap-4">
      <p className="text-sm font-semibold text-pitch-300">{context}</p>
      <section className="rounded-3xl bg-pitch-800 p-4 sm:p-6">
        <h1 className="sr-only">
          {match.home_team.name} v {match.away_team.name}
        </h1>
        <div className="flex items-center justify-between gap-3">
          <span
            className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-extrabold uppercase tracking-wide ${
              match.status === 'live' ? 'bg-gold text-ink' : 'bg-pitch-950 text-pitch-200'
            }`}
          >
            {match.status === 'live' && <span className="h-2 w-2 animate-pulse rounded-full bg-ink" aria-hidden="true" />}
            {status}
          </span>
          {match.status === 'live' && <RefreshResults />}
        </div>
        <div className="mt-4 grid grid-cols-[1fr_auto_1fr] items-center gap-3">
          <div className="flex min-w-0 flex-col items-center gap-2 text-center">
            <TeamBadge team={match.home_team} size="lg" />
            <p aria-hidden="true" className="w-full truncate font-display text-2xl font-extrabold uppercase leading-none sm:text-3xl">
              {shortTeamName(match.home_team.name)}
            </p>
          </div>
          <div className="text-center">
            {started ? (
              <p className="font-display text-6xl font-extrabold tabular-nums leading-none">
                {match.home_score ?? 0}
                <span className="px-1 text-pitch-400">-</span>
                {match.away_score ?? 0}
              </p>
            ) : (
              <p className="font-display text-4xl font-bold tabular-nums leading-none text-gold">{kickoffTime(match.kickoff_time)}</p>
            )}
          </div>
          <div className="flex min-w-0 flex-col items-center gap-2 text-center">
            <TeamBadge team={match.away_team} size="lg" />
            <p aria-hidden="true" className="w-full truncate font-display text-2xl font-extrabold uppercase leading-none sm:text-3xl">
              {shortTeamName(match.away_team.name)}
            </p>
          </div>
        </div>
        <p className="mt-4 text-center text-sm text-pitch-200">
          {formatKickoff(match.kickoff_time)}
          {match.venue ? ` · ${match.venue}` : ''}
        </p>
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
