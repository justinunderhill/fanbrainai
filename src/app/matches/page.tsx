import { CompetitionFilter } from '@/components/CompetitionFilter';
import { MatchesBrowser } from '@/components/MatchesBrowser';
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

type View = 'upcoming' | 'completed';

async function getPredictedMatchIds(): Promise<{ signedIn: boolean; ids: Set<string> }> {
  const supabase = await createClient();
  const userId = await getAuthUserId(supabase);
  if (!userId) return { signedIn: false, ids: new Set() };
  const rows = await fetchAllPages<{ match_id: string }>((from, to) =>
    supabase.from('predictions').select('match_id').eq('user_id', userId).order('match_id').range(from, to),
  ).catch((error) => {
    console.error('matches page predictions failed', error);
    return [];
  });
  return { signedIn: true, ids: new Set(rows.map((p) => p.match_id)) };
}

export default async function MatchesPage({
  searchParams,
}: {
  searchParams: Promise<{ competition?: string; view?: string }>;
}) {
  const { competition: selectedCode, view: viewParam } = await searchParams;
  const supabaseConfigured = hasSupabasePublicEnv();
  let shownMatches: MatchWithTeams[] = [];
  let upcomingCount = 0;
  let completedCount = 0;
  let predictedMatchIds = new Set<string>();
  let competitions: Competition[] = [];
  let view: View = viewParam === 'completed' ? 'completed' : 'upcoming';
  let liveCompetitionIds = new Set<string>();
  let nextAction: NextAction | null = null;

  if (supabaseConfigured) {
    competitions = await getCompetitions();

    // Default to active competitions only, so a finished tournament doesn't
    // clutter the main view — an explicit ?competition= code (including an
    // archived one) always wins.
    const selected = selectedCode ? competitions.find((c) => c.code === selectedCode) : undefined;
    const competitionIds = selected
      ? [selected.id]
      : competitions.filter((c) => c.is_active).map((c) => c.id);

    // "Not final" covers scheduled/live/postponed — the set both the Upcoming
    // tab and the next-action logic need. The completed count is a head-only
    // count so the tab badge is accurate without shipping rows. The live list
    // is independent of the filter: the tab row flags other live competitions too.
    const [notFinalMatches, finalCount, liveIds, predicted] = await Promise.all([
      getNotFinalMatches(competitionIds),
      getFinalMatchCount(competitionIds),
      getLiveCompetitionIds(),
      getPredictedMatchIds(),
    ]);
    liveCompetitionIds = new Set(liveIds);
    predictedMatchIds = predicted.ids;

    // Live first, then soonest kickoff.
    const ordered = [...notFinalMatches].sort((a, b) => {
      if (a.status === 'live' && b.status !== 'live') return -1;
      if (b.status === 'live' && a.status !== 'live') return 1;
      return new Date(a.kickoff_time).getTime() - new Date(b.kickoff_time).getTime();
    });

    upcomingCount = ordered.length;
    completedCount = finalCount;

    // No explicit ?view= and nothing upcoming: land on Completed instead of an
    // empty Upcoming tab.
    if (!viewParam && upcomingCount === 0 && completedCount > 0) view = 'completed';
    shownMatches = view === 'completed' ? await getFinalMatches(competitionIds) : ordered;

    // Scoped to the competitions in view: next open match and pending results
    // both come from the not-final set (a predicted match outside it is final).
    nextAction = buildNextAction({
      signedIn: predicted.signedIn,
      predictionCount: predictedMatchIds.size,
      pendingCount: ordered.filter((m) => predictedMatchIds.has(m.id)).length,
      nextMatch: nextPredictableMatch(ordered, predictedMatchIds),
    });
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-3xl font-black">Matches</h1>
        <p className="mt-2 text-gray-400">Open a match, predict the score, then let FanBrain AI judge the pick.</p>
      </div>
      {!supabaseConfigured && <SetupNotice />}
      {competitions.length > 0 && (
        <CompetitionFilter
          competitions={competitions}
          selectedCode={selectedCode ?? null}
          liveCompetitionIds={liveCompetitionIds}
        />
      )}
      {nextAction && <NextActionCard action={nextAction} />}
      {supabaseConfigured && (
        <MatchesBrowser
          matches={shownMatches}
          predictedMatchIds={[...predictedMatchIds]}
          view={view}
          upcomingCount={upcomingCount}
          completedCount={completedCount}
          competitionCode={selectedCode ?? null}
        />
      )}
    </div>
  );
}
