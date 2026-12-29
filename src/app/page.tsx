import Link from 'next/link';
import { ChevronRight, Clock, Crown } from 'lucide-react';
import { MatchDayList, MatchRow, type RowFlags } from '@/components/MatchRow';
import { NextActionCard } from '@/components/NextActionCard';
import { ResultsRecap, type RecapItem } from '@/components/ResultsRecap';
import { RoundRecapCard } from '@/components/RoundRecapCard';
import { RoundStreakCard } from '@/components/RoundStreakCard';
import { SetupNotice } from '@/components/SetupNotice';
import { ShareButton } from '@/components/ShareButton';
import { TeamBadge } from '@/components/TeamBadge';
import {
  getCompetitions,
  getLeaderboard,
  getLiveMatches,
  getScheduledMatches,
  getTopOfTheLog,
  getUpcomingCompetitionKickoff,
} from '@/lib/data/public';
import { buildNextAction, fetchNextUnpredictedMatch, type NextAction } from '@/lib/next-action';
import { fetchRoundRecap, type RoundRecap } from '@/lib/round-recap';
import { fetchRoundStreak, type RoundStreak } from '@/lib/round-streak';
import { currentStreak } from '@/lib/scoring';
import { getAuthUserId } from '@/lib/supabase/auth';
import { hasSupabasePublicEnv } from '@/lib/supabase/config';
import { fetchAllPages, MATCH_WITH_TEAMS_SELECT } from '@/lib/supabase/queries';
import { createClient } from '@/lib/supabase/server';
import type { MatchStatus, MatchWithTeams, Prediction } from '@/lib/types';
import { competitionLabel } from '@/lib/utils';

const UPCOMING_SHOWN = 6;
// The recap only ever shows picks the fan hasn't seen yet, which are always the
// most recent ones; older settled picks don't need to be sent to the browser.
const RECAP_LIMIT = 30;

type NextTournament = { competitionName: string; daysUntil: number };

/**
 * "Days until X kicks off": calendar-day diff (UTC midnight to UTC midnight),
 * not a raw duration ceil, so a same-day evening kickoff doesn't read a day
 * ahead. Computed here rather than in the component body, since Date.now() is
 * an impure call the React Compiler forbids during render.
 */
async function getNextTournamentCountdown(): Promise<NextTournament | null> {
  const next = await getUpcomingCompetitionKickoff();
  if (!next) return null;
  const kickoffDate = new Date(next.kickoffTime);
  const kickoffMidnight = Date.UTC(kickoffDate.getUTCFullYear(), kickoffDate.getUTCMonth(), kickoffDate.getUTCDate());
  const nowDate = new Date();
  const todayMidnight = Date.UTC(nowDate.getUTCFullYear(), nowDate.getUTCMonth(), nowDate.getUTCDate());
  const daysUntil = Math.round((kickoffMidnight - todayMidnight) / 86_400_000);
  return daysUntil > 0 ? { competitionName: next.competitionName, daysUntil } : null;
}

type PickSummary = {
  id: string;
  match_id: string;
  points_awarded: number;
  match: { status: MatchStatus; kickoff_time: string };
};

type FanData = {
  nextAction: NextAction;
  predicted: Set<string>;
  clubs: Set<string>;
  recap: { settled: RecapItem[]; rank: number | null; streak: { current: number; best: number } } | null;
  roundRecap: RoundRecap | null;
  roundStreak: RoundStreak | null;
};

async function getFanData(): Promise<FanData> {
  const supabase = await createClient();
  const userId = await getAuthUserId(supabase);

  if (!userId) {
    return {
      nextAction: buildNextAction({ signedIn: false, predictionCount: 0, pendingCount: 0, nextMatch: null }),
      predicted: new Set(),
      clubs: new Set(),
      recap: null,
      roundRecap: null,
      roundStreak: null,
    };
  }

  // One light query covers counts, pending results and the streak; full rows
  // are only fetched for the handful of recent settled picks the recap shows.
  const [picks, nextMatch, clubResult, roundRecap, roundStreak] = await Promise.all([
    fetchAllPages<PickSummary>((from, to) =>
      supabase
        .from('predictions')
        .select('id, match_id, points_awarded, match:matches!inner(status, kickoff_time)')
        .eq('user_id', userId)
        .order('id')
        .range(from, to)
        .overrideTypes<PickSummary[], { merge: false }>(),
    ).catch((error) => {
      console.error('home picks failed', error);
      return [] as PickSummary[];
    }),
    fetchNextUnpredictedMatch(supabase),
    supabase.from('user_clubs').select('team_id').eq('user_id', userId),
    fetchRoundRecap(supabase, userId),
    fetchRoundStreak(supabase, userId),
  ]);
  const predicted = new Set(picks.map((p) => p.match_id));
  const clubs = new Set((clubResult.data ?? []).map((c: { team_id: string }) => c.team_id));

  const pendingCount = picks.filter((p) => p.match.status !== 'final').length;
  const nextAction = buildNextAction({ signedIn: true, predictionCount: picks.length, pendingCount, nextMatch });
  if (picks.length === 0) {
    return { nextAction, predicted, clubs, roundRecap, roundStreak, recap: { settled: [], rank: null, streak: { current: 0, best: 0 } } };
  }

  const settledPicks = picks
    .filter((p) => p.match.status === 'final')
    .sort((a, b) => new Date(b.match.kickoff_time).getTime() - new Date(a.match.kickoff_time).getTime());
  const streak = currentStreak(settledPicks.map((p) => ({ prediction: p, match: p.match })));
  const recentIds = settledPicks.slice(0, RECAP_LIMIT).map((p) => p.id);

  const [recentResult, standings] = await Promise.all([
    recentIds.length
      ? supabase.from('predictions').select(`*, match:matches(${MATCH_WITH_TEAMS_SELECT})`).in('id', recentIds)
      : Promise.resolve({ data: [] }),
    // Rank uses the same default scope as /leaderboard: active competitions only.
    getLeaderboard(null),
  ]);

  const settled = ((recentResult.data ?? []) as (Prediction & { match: MatchWithTeams | null })[])
    .filter((row) => row.match)
    .map(({ match, ...prediction }) => ({ prediction: prediction as Prediction, match: match! }))
    .sort((a, b) => new Date(b.match.kickoff_time).getTime() - new Date(a.match.kickoff_time).getTime());

  const index = standings.findIndex((row) => row.user_id === userId);
  return { nextAction, predicted, clubs, roundRecap, roundStreak, recap: { settled, rank: index >= 0 ? index + 1 : null, streak } };
}

export default async function Home() {
  if (!hasSupabasePublicEnv()) return <SetupNotice />;

  const [upcoming, liveMatches, topOfTheLog, nextTournament, fanData, competitions] = await Promise.all([
    getScheduledMatches(UPCOMING_SHOWN),
    getLiveMatches(),
    getTopOfTheLog(),
    getNextTournamentCountdown(),
    getFanData(),
    getCompetitions(),
  ]);
  // Server component: renders once per request, so reading the clock here is safe.
  // eslint-disable-next-line react-hooks/purity
  const now = Date.now();
  const { recap, roundRecap, roundStreak, nextAction, predicted, clubs } = fanData;
  const labels = new Map(competitions.map((c) => [c.id, competitionLabel(c.code, c.name)]));
  const flags = (m: MatchWithTeams): RowFlags => ({
    competition: labels.get(m.competition_id),
    predicted: predicted.has(m.id),
    yourClub: clubs.has(m.home_team.id) || clubs.has(m.away_team.id),
  });

  return (
    <div className="mx-auto flex max-w-2xl flex-col gap-6">
      {roundStreak?.comeback != null && (
        <Link href="/six" className="rounded-3xl focus-visible:outline focus-visible:outline-2 focus-visible:outline-gold">
          <RoundStreakCard streak={roundStreak} />
        </Link>
      )}
      {roundRecap && <RoundRecapCard recap={roundRecap} streak={roundStreak} />}
      {recap && recap.settled.length > 0 && <ResultsRecap settled={recap.settled} rank={recap.rank} streak={recap.streak} />}

      <section className="rounded-3xl bg-pitch-800 p-5 sm:p-8">
        {nextTournament && (
          <p className="mb-4 inline-flex items-center gap-2 rounded-full bg-pitch-950 px-3 py-1.5 text-sm font-bold text-pitch-200">
            <Clock size={15} aria-hidden="true" />
            {nextTournament.daysUntil} {nextTournament.daysUntil === 1 ? 'day' : 'days'} until {nextTournament.competitionName} kicks off
          </p>
        )}
        <h1 className="font-display text-5xl font-extrabold uppercase leading-[0.9] sm:text-7xl">
          Call the scores.
          <br />
          <span className="text-gold">Beat the Brain.</span>
        </h1>
        <p className="mt-4 max-w-xl text-pitch-200">
          Predict the PSL, Premier League and Champions League. FanBrain&apos;s AI reacts to every pick, the weekly tables reset every
          Monday, and there&apos;s no betting, just bragging rights.
        </p>
        <div className="mt-6 flex flex-wrap gap-3">
          <Link href="/six" className="btn btn-primary px-6 py-3 text-base">Play the Weekly Six</Link>
          <Link href="/tables" className="btn btn-ghost px-6 py-3 text-base">View the tables</Link>
        </div>
      </section>

      <Link
        href="/six"
        className="flex items-center gap-4 rounded-3xl bg-pitch-800 p-4 text-chalk transition-colors hover:bg-pitch-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-gold sm:p-5"
      >
        <span className="grid h-14 w-14 shrink-0 place-items-center rounded-2xl bg-gold font-display text-3xl font-extrabold text-ink">6</span>
        <span className="min-w-0 flex-1">
          <span className="block font-display text-3xl font-extrabold uppercase leading-none">Your Weekly Six</span>
          <span className="mt-1 block text-sm text-pitch-200">Six big matches this week. Call the scores, pick one for double points.</span>
        </span>
        <ChevronRight size={22} className="shrink-0 text-gold" aria-hidden="true" />
      </Link>

      <NextActionCard action={nextAction} />

      {liveMatches.length > 0 && (
        <section>
          <SectionHeading title="Live now" />
          <ul className="flex flex-col gap-1.5">
            {liveMatches.map((m) => (
              <li key={m.id}>
                <MatchRow match={m} now={now} {...flags(m)} />
              </li>
            ))}
          </ul>
        </section>
      )}

      {upcoming.length > 0 && (
        <section>
          <SectionHeading title="Coming up" href="/matches" linkLabel="All matches" />
          <MatchDayList matches={upcoming} flags={flags} now={now} />
        </section>
      )}

      {topOfTheLog.length > 0 && (
        <section>
          <SectionHeading title="Top of the log" href="/table" linkLabel="Full log" />
          <ul className="flex flex-col gap-1.5">
            {topOfTheLog.map(({ competition, leader }) => (
              <li key={competition.id}>
                <Link
                  href={`/table?competition=${competition.code}`}
                  className="flex min-h-16 items-center gap-3 rounded-2xl bg-pitch-800 px-3.5 py-3 transition-colors hover:bg-pitch-700"
                >
                  <Crown size={18} className="shrink-0 text-gold" aria-hidden="true" />
                  <TeamBadge team={leader.team} size="sm" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-bold">{leader.team.name}</span>
                    <span className="block text-xs font-semibold text-pitch-300">{competitionLabel(competition.code, competition.name)}</span>
                  </span>
                  <span className="text-right">
                    <span className="block font-display text-2xl font-extrabold tabular-nums leading-none text-gold">{leader.points}</span>
                    <span className="text-xs text-pitch-300">pts</span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="flex items-center gap-4 rounded-3xl bg-pitch-800 p-4 sm:p-5">
        <div className="min-w-0 flex-1">
          <h2 className="font-display text-3xl font-extrabold uppercase leading-none">Bring your mates</h2>
          <p className="mt-1 text-sm text-pitch-200">More rivals, more bragging rights.</p>
        </div>
        <ShareButton
          path="/"
          title="FanBrain AI"
          label="Invite"
          className="btn btn-primary shrink-0 px-5 py-2.5"
          shareText="I'm predicting the football on FanBrain. Make your calls and see if you can beat the Brain:"
        />
      </section>
    </div>
  );
}

function SectionHeading({ title, href, linkLabel }: { title: string; href?: string; linkLabel?: string }) {
  return (
    <div className="mb-3 flex items-end justify-between gap-3">
      <h2 className="font-display text-3xl font-extrabold uppercase leading-none">{title}</h2>
      {href && linkLabel && (
        <Link href={href} className="inline-flex min-h-11 items-center gap-1 text-sm font-bold text-gold underline-offset-2 hover:underline">
          {linkLabel}
          <ChevronRight size={16} aria-hidden="true" />
        </Link>
      )}
    </div>
  );
}
