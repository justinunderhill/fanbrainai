import Link from 'next/link';
import { BrainCircuit, Clock, Crown, Flame, Globe2, Trophy } from 'lucide-react';
import { MatchCard } from '@/components/MatchCard';
import { NextActionCard } from '@/components/NextActionCard';
import { ResultsRecap, type RecapItem } from '@/components/ResultsRecap';
import { SetupNotice } from '@/components/SetupNotice';
import { ShareButtons } from '@/components/ShareButtons';
import { TeamBadge } from '@/components/TeamBadge';
import {
  getLeaderboard,
  getLiveMatches,
  getScheduledMatches,
  getTopOfTheLog,
  getUpcomingCompetitionKickoff,
  type TopOfTheLog,
} from '@/lib/data/public';
import { buildNextAction, fetchNextUnpredictedMatch, type NextAction } from '@/lib/next-action';
import { currentStreak } from '@/lib/scoring';
import { getAuthUserId } from '@/lib/supabase/auth';
import { hasSupabasePublicEnv } from '@/lib/supabase/config';
import { fetchAllPages, MATCH_WITH_TEAMS_SELECT } from '@/lib/supabase/queries';
import { createClient } from '@/lib/supabase/server';
import type { MatchStatus, MatchWithTeams, Prediction } from '@/lib/types';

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
  points_awarded: number;
  match: { status: MatchStatus; kickoff_time: string };
};

type FanData = {
  nextAction: NextAction;
  recap: { settled: RecapItem[]; rank: number | null; streak: { current: number; best: number } } | null;
};

async function getFanData(): Promise<FanData> {
  const supabase = await createClient();
  const userId = await getAuthUserId(supabase);

  if (!userId) {
    return {
      nextAction: buildNextAction({ signedIn: false, predictionCount: 0, pendingCount: 0, nextMatch: null }),
      recap: null,
    };
  }

  // One light query covers counts, pending results and the streak; full rows
  // are only fetched for the handful of recent settled picks the recap shows.
  const [picks, nextMatch] = await Promise.all([
    fetchAllPages<PickSummary>((from, to) =>
      supabase
        .from('predictions')
        .select('id, points_awarded, match:matches!inner(status, kickoff_time)')
        .eq('user_id', userId)
        .order('id')
        .range(from, to)
        .overrideTypes<PickSummary[], { merge: false }>(),
    ).catch((error) => {
      console.error('home picks failed', error);
      return [] as PickSummary[];
    }),
    fetchNextUnpredictedMatch(supabase),
  ]);

  const pendingCount = picks.filter((p) => p.match.status !== 'final').length;
  const nextAction = buildNextAction({ signedIn: true, predictionCount: picks.length, pendingCount, nextMatch });
  if (picks.length === 0) {
    return { nextAction, recap: { settled: [], rank: null, streak: { current: 0, best: 0 } } };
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
  return { nextAction, recap: { settled, rank: index >= 0 ? index + 1 : null, streak } };
}

export default async function Home() {
  const supabaseConfigured = hasSupabasePublicEnv();
  const [displayedMatches, liveMatches, topOfTheLog, nextTournament, fanData] = supabaseConfigured
    ? await Promise.all([
        getScheduledMatches(UPCOMING_SHOWN),
        getLiveMatches(),
        getTopOfTheLog(),
        getNextTournamentCountdown(),
        getFanData(),
      ])
    : [[], [], [] as TopOfTheLog[], null, null];
  const featuredMatch = displayedMatches[0];
  const recap = fanData?.recap ?? null;
  const nextAction = fanData?.nextAction ?? null;

  return (
    <div className="space-y-10">
      {recap && recap.settled.length > 0 && <ResultsRecap settled={recap.settled} rank={recap.rank} streak={recap.streak} />}
      <section className="stadium-hero relative overflow-hidden rounded-[2rem] border border-white/10 p-6 shadow-glow sm:p-8 md:p-12">
        <div className="pitch-lines pointer-events-none absolute inset-0 opacity-60" />
        <div className="pointer-events-none absolute inset-x-0 bottom-0 h-24 bg-gradient-to-t from-emerald-400/18 to-transparent" />
        <div className="relative max-w-3xl">
          <p className="mb-4 inline-flex rounded-full border border-amber-300/35 bg-amber-300/12 px-4 py-2 text-sm font-bold text-amber-100 shadow-[0_0_30px_rgba(251,191,36,0.16)]">
            AI football engagement lab
          </p>
          {nextTournament && (
            <p className="mb-4 ml-2 inline-flex items-center gap-2 rounded-full border border-sky-300/35 bg-sky-400/12 px-4 py-2 text-sm font-bold text-sky-100">
              <Clock size={16} />
              {nextTournament.daysUntil} {nextTournament.daysUntil === 1 ? 'day' : 'days'} until {nextTournament.competitionName} kicks off
            </p>
          )}
          <h1 className="text-4xl font-black tracking-tight md:text-6xl">Make your predictions. Let AI reveal what kind of fan you really are.</h1>
          <p className="mt-5 max-w-2xl text-lg text-gray-200">
            FanBrain AI turns match predictions into AI verdicts, safe roasts, post-match debriefs, and dynamic fan personalities. No betting. Just football brains, chaos, and bragging rights.
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            <Link href="/six" className="btn btn-primary px-6 py-3 text-base">Play the Weekly Six</Link>
            <Link href="/leaderboard" className="btn btn-ghost px-6 py-3 text-base">View leaderboard</Link>
          </div>
          <div className="mt-8 grid gap-3 sm:grid-cols-3">
            <div className="rounded-2xl border border-white/10 bg-gray-950/55 p-4 backdrop-blur">
              <BrainCircuit className="mb-3 text-emerald-300" size={22} />
              <p className="text-sm font-black">AI verdicts</p>
              <p className="mt-1 text-xs text-gray-300">Sharp takes after every pick.</p>
            </div>
            <div className="rounded-2xl border border-white/10 bg-gray-950/55 p-4 backdrop-blur">
              <Flame className="mb-3 text-orange-300" size={22} />
              <p className="text-sm font-black">Safe roasts</p>
              <p className="mt-1 text-xs text-gray-300">Playful heat, no abuse.</p>
            </div>
            <div className="rounded-2xl border border-white/10 bg-gray-950/55 p-4 backdrop-blur">
              <Globe2 className="mb-3 text-sky-300" size={22} />
              <p className="text-sm font-black">Global fever</p>
              <p className="mt-1 text-xs text-gray-300">Built for Premier League, Champions League &amp; more.</p>
            </div>
          </div>
          {featuredMatch && (
            <div className="mt-8 inline-flex max-w-full items-center gap-3 rounded-2xl border border-white/10 bg-white/10 px-4 py-3 text-sm text-gray-200 backdrop-blur">
              <Trophy size={17} className="shrink-0 text-amber-200" />
              <span className="inline-flex min-w-0 items-center gap-2 font-bold">
                <span className="shrink-0">Next up:</span>
                <TeamBadge team={featuredMatch.home_team} size="sm" />
                <span className="truncate">{featuredMatch.home_team.name}</span>
                <span className="shrink-0 text-gray-400">vs</span>
                <TeamBadge team={featuredMatch.away_team} size="sm" />
                <span className="truncate">{featuredMatch.away_team.name}</span>
              </span>
            </div>
          )}
        </div>
      </section>

      <Link
        href="/six"
        className="flex items-center gap-4 rounded-3xl bg-pitch-800 p-5 text-chalk transition-colors hover:bg-pitch-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-gold"
      >
        <span className="grid h-14 w-14 shrink-0 place-items-center rounded-2xl bg-gold font-display text-3xl font-extrabold text-ink">6</span>
        <span className="min-w-0 flex-1">
          <span className="block font-display text-3xl font-extrabold uppercase leading-none">Your Weekly Six</span>
          <span className="mt-1 block text-sm text-pitch-200">Six big matches this week. Call the scores, pick one for double points.</span>
        </span>
        <span className="hidden rounded-2xl bg-gold px-4 py-2 font-bold text-ink sm:block">Play</span>
      </Link>

      {nextAction && <NextActionCard action={nextAction} />}

      {topOfTheLog.length > 0 && (
        <section>
          <div className="mb-5 flex items-end justify-between">
            <div>
              <h2 className="text-2xl font-black">Top of the log</h2>
              <p className="text-gray-400">Who&apos;s leading each competition right now.</p>
            </div>
            <Link href="/table" className="text-sm font-bold text-emerald-300">Full table</Link>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            {topOfTheLog.map(({ competition, leader }) => (
                <Link
                  key={competition.id}
                  href={`/table?competition=${competition.code}`}
                  className="card-gradient card-interactive flex items-center gap-3 rounded-3xl border border-white/10 p-5 shadow-glow"
                >
                  <span className="rounded-2xl border border-amber-300/30 bg-amber-300/10 p-3 text-amber-200">
                    <Crown size={20} />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-bold uppercase tracking-wide text-gray-400">{competition.name}</p>
                    <div className="mt-1 flex items-center gap-2">
                      <TeamBadge team={leader.team} size="sm" />
                      <span className="truncate font-black text-white">{leader.team.name}</span>
                    </div>
                  </div>
                  <div className="shrink-0 text-right">
                    <p className="text-xl font-black tabular-nums text-emerald-300">{leader.points}</p>
                    <p className="text-xs text-gray-400">pts</p>
                  </div>
                </Link>
              ))}
          </div>
        </section>
      )}

      {liveMatches.length > 0 && (
        <section>
          <div className="mb-5 flex items-center gap-3">
            <span className="inline-flex items-center gap-2 rounded-full border border-red-300/40 bg-red-400/15 px-3 py-1 text-sm font-black text-red-100">
              <span className="h-2 w-2 animate-pulse rounded-full bg-red-400" />
              Live now
            </span>
            <p className="text-gray-400">Matches in progress right now.</p>
          </div>
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {liveMatches.map((match) => <MatchCard key={match.id} match={match} />)}
          </div>
        </section>
      )}

      <section>
        {!supabaseConfigured && <div className="mb-5"><SetupNotice /></div>}
        <div className="mb-5 flex items-end justify-between">
          <div>
            <h2 className="text-2xl font-black">Upcoming matches</h2>
            <p className="text-gray-400">Make your picks before kickoff and climb the leaderboard.</p>
          </div>
          <Link href="/matches" className="text-sm font-bold text-emerald-300">See all</Link>
        </div>
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {displayedMatches.map((match) => <MatchCard key={match.id} match={match} />)}
        </div>
      </section>

      <section>
        <div className="mb-5">
          <h2 className="text-2xl font-black">Spread the word</h2>
          <p className="text-gray-400">Pull your friends into the football chaos — more rivals, more bragging rights.</p>
        </div>
        <ShareButtons
          path="/"
          showImage={false}
          tone="amber"
          title="FanBrain AI"
          heading="Invite friends to FanBrain"
          blurb="Share the app so your group can predict, get AI verdicts, and battle for the leaderboard together."
          shareText="Predicting Premier League, Champions League and more with FanBrain AI — make your calls and find out what kind of fan you really are ⚽"
        />
      </section>
    </div>
  );
}
