import type { Metadata } from 'next';
import Link from 'next/link';
import { SetupNotice } from '@/components/SetupNotice';
import { WeeklySix, type SixBrainPick, type SixMatch, type SixPrediction } from '@/components/WeeklySix';
import { roundNumberAt } from '@/lib/rounds';
import { getAuthUserId } from '@/lib/supabase/auth';
import { hasSupabasePublicEnv } from '@/lib/supabase/config';
import { MATCH_WITH_TEAMS_SELECT } from '@/lib/supabase/queries';
import { createClient } from '@/lib/supabase/server';

export const metadata: Metadata = {
  title: 'Weekly Six · FanBrain AI',
  description: 'Six matches, one Big Call. Predict the scores and beat your mates.',
};

type RoundRow = {
  id: string;
  number: number;
  starts_at: string;
  ends_at: string;
  brain_locked_at: string | null;
  round_matches: { match: SixMatch | null }[];
};

const dayMonth = new Intl.DateTimeFormat('en-ZA', {
  weekday: 'short',
  day: 'numeric',
  month: 'short',
  timeZone: 'Africa/Johannesburg',
});

function roundDates(round: RoundRow) {
  // ends_at is the next Monday 00:00 SAST; the last day shown is the Sunday before it.
  const lastDay = new Date(new Date(round.ends_at).getTime() - 60_000);
  return `${dayMonth.format(new Date(round.starts_at))} to ${dayMonth.format(lastDay)}`;
}

export default async function SixPage({ searchParams }: { searchParams: Promise<{ round?: string }> }) {
  if (!hasSupabasePublicEnv()) {
    return <SetupNotice />;
  }

  const supabase = await createClient();
  // Server component: renders once per request, so reading the clock here is safe.
  // eslint-disable-next-line react-hooks/purity
  const now = Date.now();
  const current = roundNumberAt(now);
  const [{ round: requested }, userId, roundsResult] = await Promise.all([
    searchParams,
    getAuthUserId(supabase),
    supabase
      .from('rounds')
      .select(
        `id, number, starts_at, ends_at, brain_locked_at, round_matches(match:matches(${MATCH_WITH_TEAMS_SELECT}, competition:competitions(code, name)))`,
      )
      .gte('number', current - 1)
      .lte('number', current + 1)
      .order('number')
      .overrideTypes<RoundRow[], { merge: false }>(),
  ]);

  const rounds = (roundsResult.data ?? []).filter((r) => r.round_matches.some((rm) => rm.match));
  const hasOpenMatch = (r: RoundRow) =>
    r.round_matches.some((rm) => rm.match && rm.match.status === 'scheduled' && new Date(rm.match.kickoff_time).getTime() > now);

  // Show the round asked for; otherwise this week's round while it still has
  // picks to make, then next week's, then whatever is left to look back on.
  const round =
    rounds.find((r) => String(r.number) === requested) ??
    rounds.find((r) => r.number === current && hasOpenMatch(r)) ??
    rounds.find((r) => r.number === current + 1) ??
    rounds.find((r) => r.number === current) ??
    rounds.at(-1);

  if (!round) {
    return (
      <div className="mx-auto max-w-xl rounded-3xl bg-pitch-900 p-6 text-chalk">
        <h1 className="font-display text-5xl font-extrabold uppercase leading-none">Your Weekly Six</h1>
        <p className="mt-3 text-pitch-200">The next six matches are being chosen. Check back soon.</p>
      </div>
    );
  }

  const matches = round.round_matches
    .map((rm) => rm.match)
    .filter((m): m is SixMatch => Boolean(m))
    .sort((a, b) => a.kickoff_time.localeCompare(b.kickoff_time) || a.id.localeCompare(b.id));

  // Row-level security only returns the Brain's picks for matches that have kicked off.
  const { data: brainData } = await supabase
    .from('brain_picks')
    .select('match_id, predicted_home_score, predicted_away_score, is_big_call, quip, points_awarded, bonus_points')
    .eq('round_id', round.id);
  const brainPicks = (brainData ?? []) as SixBrainPick[];

  let predictions: SixPrediction[] = [];
  let bigCall: string | null = null;
  if (userId) {
    const [predictionResult, bigCallResult] = await Promise.all([
      supabase
        .from('predictions')
        .select('match_id, predicted_home_score, predicted_away_score, predicted_winner_team_id, points_awarded, bonus_points')
        .eq('user_id', userId)
        .in('match_id', matches.map((m) => m.id)),
      supabase.from('big_calls').select('match_id').eq('user_id', userId).eq('round_id', round.id).maybeSingle(),
    ]);
    predictions = (predictionResult.data ?? []) as SixPrediction[];
    bigCall = bigCallResult.data?.match_id ?? null;
  }

  const tabs = rounds.map((r) => ({
    number: r.number,
    label: r.number < current ? 'Last round' : r.number === current ? 'This round' : 'Next round',
    active: r.id === round.id,
  }));

  return (
    <div className="-mx-4 -mt-8 min-h-screen bg-pitch-900 px-4 pb-8 pt-6 text-chalk sm:mx-0 sm:mt-0 sm:rounded-[2rem] sm:px-6">
      <div className="mx-auto max-w-xl">
        <p className="text-sm font-semibold text-pitch-300">
          Round {round.number} · {roundDates(round)}
        </p>
        <h1 className="mt-1 font-display text-5xl font-extrabold uppercase leading-none">Your Weekly Six</h1>
        {tabs.length > 1 && (
          <nav aria-label="Rounds" className="mt-4 flex gap-1 rounded-2xl bg-pitch-800 p-1">
            {tabs.map((t) => (
              <Link
                key={t.number}
                href={`/six?round=${t.number}`}
                aria-current={t.active ? 'page' : undefined}
                className={`flex min-h-11 flex-1 items-center justify-center rounded-xl text-sm font-bold ${
                  t.active ? 'bg-gold text-ink' : 'text-pitch-200 hover:text-chalk'
                }`}
              >
                {t.label}
              </Link>
            ))}
          </nav>
        )}
      </div>
      <div className="mt-4">
        <WeeklySix
          key={round.id}
          roundId={round.id}
          matches={matches}
          predictions={predictions}
          initialBigCall={bigCall}
          brainLocked={Boolean(round.brain_locked_at)}
          brainPicks={brainPicks}
        />
      </div>
      <p className="mx-auto mt-2 max-w-xl text-center text-sm text-pitch-300">
        Points: 5 for the exact score, 4 for the right result and margin, 3 for the right result, 1 for one team&apos;s goals.
        Want more? <Link href="/matches" className="font-semibold text-gold underline-offset-2 hover:underline">Predict any other match</Link>.
      </p>
    </div>
  );
}
