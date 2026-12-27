import type { Metadata } from 'next';
import { CompetitionFilter } from '@/components/CompetitionFilter';
import { MatchesBrowser } from '@/components/MatchesBrowser';
import type { RowFlags } from '@/components/MatchRow';
import { NextActionCard } from '@/components/NextActionCard';
import { SetupNotice } from '@/components/SetupNotice';
import {
  getCompetitions,
  getFinalMatchCount,
  getFinalMatches,
  getLiveCompetitionIds,
  getNotFinalMatches,
} from '@/lib/data/public';
import { buildNextAction, nextPredictableMatch, type NextAction } from '@/lib/next-action';
import { getAuthUserId } from '@/lib/supabase/auth';
import { hasSupabasePublicEnv } from '@/lib/supabase/config';
import { fetchAllPages } from '@/lib/supabase/queries';
import { createClient } from '@/lib/supabase/server';
import type { Competition, MatchWithTeams } from '@/lib/types';
import { competitionLabel } from '@/lib/utils';

export const metadata: Metadata = {
  title: 'Matches · FanBrain AI',
  description: 'Upcoming fixtures and results. Predict any match before kickoff.',
};

type View = 'upcoming' | 'completed';

/** Fixtures and results show the next or last two weeks unless ?range=all. */
const WINDOW_MS = 14 * 24 * 60 * 60 * 1000;
/** When the window is empty (a break in the calendar), show this many instead. */
const FALLBACK_SHOWN = 20;

async function getViewer(): Promise<{ signedIn: boolean; predicted: Set<string>; clubs: Set<string> }> {
  const supabase = await createClient();
  const userId = await getAuthUserId(supabase);
  if (!userId) return { signedIn: false, predicted: new Set(), clubs: new Set() };
  const [rows, clubResult] = await Promise.all([
    fetchAllPages<{ match_id: string }>((from, to) =>
      supabase.from('predictions').select('match_id').eq('user_id', userId).order('match_id').range(from, to),
    ).catch((error) => {
      console.error('matches page predictions failed', error);
      return [];
    }),
    supabase.from('user_clubs').select('team_id').eq('user_id', userId),
  ]);
  return {
    signedIn: true,
    predicted: new Set(rows.map((p) => p.match_id)),
    clubs: new Set((clubResult.data ?? []).map((c: { team_id: string }) => c.team_id)),
  };
}

/** Keep matches inside the window; if none are, keep the first few so the page is never blank. */
function windowed(matches: MatchWithTeams[], inWindow: (m: MatchWithTeams) => boolean, all: boolean) {
  if (all) return matches;
  const shown = matches.filter(inWindow);
  return shown.length > 0 ? shown : matches.slice(0, FALLBACK_SHOWN);
}

export default async function MatchesPage({
  searchParams,
}: {
  searchParams: Promise<{ competition?: string; view?: string; range?: string }>;
}) {
  if (!hasSupabasePublicEnv()) return <SetupNotice />;

  const { competition: selectedCode, view: viewParam, range } = await searchParams;
  const all = range === 'all';
  // Server component: renders once per request, so reading the clock here is safe.
  // eslint-disable-next-line react-hooks/purity
  const now = Date.now();
  let view: View = viewParam === 'completed' ? 'completed' : 'upcoming';

  const competitions: Competition[] = await getCompetitions();
  // Default to active competitions only; an explicit ?competition= code
  // (including an archived one) always wins.
  const selected = selectedCode ? competitions.find((c) => c.code === selectedCode) : undefined;
  const competitionIds = selected ? [selected.id] : competitions.filter((c) => c.is_active).map((c) => c.id);

  const [notFinal, completedCount, liveIds, viewer] = await Promise.all([
    getNotFinalMatches(competitionIds),
    getFinalMatchCount(competitionIds),
    getLiveCompetitionIds(),
    getViewer(),
  ]);

  // Postponed games keep their old kickoff, so they'd sort to the top of the
  // list; they get their own group instead. Live first, then soonest kickoff.
  const postponed = notFinal.filter((m) => m.status === 'postponed');
  const upcoming = notFinal
    .filter((m) => m.status !== 'postponed')
    .sort((a, b) => {
      if (a.status === 'live' && b.status !== 'live') return -1;
      if (b.status === 'live' && a.status !== 'live') return 1;
      return Date.parse(a.kickoff_time) - Date.parse(b.kickoff_time);
    });

  // No explicit ?view= and nothing upcoming: land on Results instead of an empty tab.
  if (!viewParam && upcoming.length === 0 && completedCount > 0) view = 'completed';

  let shown: MatchWithTeams[];
  let total: number;
  if (view === 'completed') {
    const finals = await getFinalMatches(competitionIds);
    total = finals.length;
    shown = windowed(finals, (m) => Date.parse(m.kickoff_time) >= now - WINDOW_MS, all);
  } else {
    total = upcoming.length;
    shown = windowed(upcoming, (m) => m.status === 'live' || Date.parse(m.kickoff_time) < now + WINDOW_MS, all);
  }

  const labels = new Map(competitions.map((c) => [c.id, competitionLabel(c.code, c.name)]));
  const flags: Record<string, RowFlags> = {};
  for (const m of [...shown, ...postponed]) {
    flags[m.id] = {
      competition: selected ? undefined : labels.get(m.competition_id),
      predicted: viewer.predicted.has(m.id),
      yourClub: viewer.clubs.has(m.home_team.id) || viewer.clubs.has(m.away_team.id),
    };
  }

  const nextAction: NextAction = buildNextAction({
    signedIn: viewer.signedIn,
    predictionCount: viewer.predicted.size,
    pendingCount: notFinal.filter((m) => viewer.predicted.has(m.id)).length,
    nextMatch: nextPredictableMatch(upcoming, viewer.predicted),
  });

  return (
    <div className="mx-auto flex max-w-2xl flex-col gap-5">
      <div>
        <p className="text-sm font-semibold text-pitch-300">Predict any match before kickoff</p>
        <h1 className="mt-1 font-display text-5xl font-extrabold uppercase leading-none">Matches</h1>
      </div>
      {competitions.length > 0 && (
        <CompetitionFilter competitions={competitions} selectedCode={selectedCode ?? null} liveCompetitionIds={new Set(liveIds)} />
      )}
      <NextActionCard action={nextAction} />
      <MatchesBrowser
        matches={shown}
        postponed={view === 'upcoming' ? postponed : []}
        hiddenCount={total - shown.length}
        view={view}
        upcomingCount={upcoming.length}
        completedCount={completedCount}
        competitionCode={selectedCode ?? null}
        flags={flags}
        now={now}
      />
    </div>
  );
}
