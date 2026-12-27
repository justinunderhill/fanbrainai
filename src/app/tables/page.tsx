import type { Metadata } from 'next';
import Link from 'next/link';
import { Brain, ChevronDown, ChevronLeft, ChevronRight, ChevronUp, Minus } from 'lucide-react';
import { SetupNotice } from '@/components/SetupNotice';
import { getRounds, getSixTable, type RoundSummary } from '@/lib/data/public';
import { roundNumberAt } from '@/lib/rounds';
import { getAuthUserId } from '@/lib/supabase/auth';
import { hasSupabasePublicEnv } from '@/lib/supabase/config';
import { createClient } from '@/lib/supabase/server';
import { ordinal, rankWithMovement, type RankedRow } from '@/lib/tables';

export const metadata: Metadata = {
  title: 'Tables · FanBrain AI',
  description: 'Weekly Six tables: this round and the season. Can you beat the Brain?',
};

const SHOWN_ROWS = 50;

const dayMonth = new Intl.DateTimeFormat('en-ZA', { day: 'numeric', month: 'short', timeZone: 'Africa/Johannesburg' });

function roundDates(r: RoundSummary) {
  const lastDay = new Date(new Date(r.endsAt).getTime() - 60_000);
  return `${dayMonth.format(new Date(r.startsAt))} to ${dayMonth.format(lastDay)}`;
}

function initials(name: string) {
  const parts = name.trim().split(/\s+/);
  return ((parts[0]?.[0] ?? '') + (parts.length > 1 ? (parts.at(-1)?.[0] ?? '') : (parts[0]?.[1] ?? ''))).toUpperCase() || '?';
}

export default async function TablesPage({ searchParams }: { searchParams: Promise<{ view?: string; round?: string }> }) {
  if (!hasSupabasePublicEnv()) return <SetupNotice />;

  const supabase = await createClient();
  const [{ view: viewParam, round: roundParam }, userId, rounds] = await Promise.all([
    searchParams,
    getAuthUserId(supabase),
    getRounds(),
  ]);
  const view = viewParam === 'season' ? 'season' : 'round';
  // Server component: renders once per request, so reading the clock here is safe.
  // eslint-disable-next-line react-hooks/purity
  const now = Date.now();
  const current = roundNumberAt(now);
  const started = rounds.filter((r) => Date.parse(r.startsAt) <= now);

  // Round view: the round asked for, else this round once it has a result,
  // else the latest round with results, else this round (empty).
  const round =
    rounds.find((r) => String(r.number) === roundParam) ??
    started.find((r) => r.number === current && r.lastResultAt) ??
    [...started].reverse().find((r) => r.lastResultAt) ??
    rounds.find((r) => r.number === current) ??
    rounds[0];

  const scope =
    view === 'season'
      ? { from: 1, to: Math.max(1, ...started.map((r) => r.number)), lastResultAt: started.map((r) => r.lastResultAt).filter(Boolean).sort().at(-1) ?? null }
      : round
        ? { from: round.number, to: round.number, lastResultAt: round.lastResultAt }
        : null;

  let rows: RankedRow[] = [];
  if (scope) {
    const [nowRows, beforeRows] = await Promise.all([
      getSixTable(scope.from, scope.to, null),
      scope.lastResultAt ? getSixTable(scope.from, scope.to, scope.lastResultAt) : Promise.resolve(null),
    ]);
    rows = rankWithMovement(nowRows, beforeRows);
  }

  const mine = userId ? rows.find((r) => r.user_id === userId) ?? null : null;
  const brain = rows.find((r) => r.is_brain) ?? null;
  const shown = rows.slice(0, SHOWN_ROWS);
  if (mine && !shown.includes(mine)) shown.push(mine);

  const prevRound = round ? rounds.find((r) => r.number === round.number - 1) : undefined;
  const nextRound = round ? rounds.find((r) => r.number === round.number + 1 && Date.parse(r.startsAt) <= now) : undefined;

  const subtitle =
    view === 'season'
      ? `Season 2 · Rounds 1 to ${scope?.to ?? 1}`
      : round
        ? `Round ${round.number} · ${roundDates(round)}${round.number === current ? ' · resets Monday' : ''}`
        : 'Weekly Six';

  let myLine = 'Make your Weekly Six picks to get on the table.';
  let myHint = view === 'season' ? 'Every Weekly Six pick this season counts.' : 'Only this round’s six count here.';
  if (mine) {
    const ahead = rows.filter((r) => r.rank < mine.rank).at(-1);
    myLine =
      mine.move === null
        ? 'New on the table'
        : mine.move > 0
          ? `Up ${mine.move} ${mine.move === 1 ? 'place' : 'places'} since the last result`
          : mine.move < 0
            ? `Down ${-mine.move} since the last result`
            : `${mine.points} ${mine.points === 1 ? 'point' : 'points'}`;
    myHint = ahead
      ? `${ahead.points - mine.points} ${ahead.points - mine.points === 1 ? 'point' : 'points'} behind ${ordinal(ahead.rank)}.`
      : 'Top of the table. Hold on to it.';
    if (brain) {
      const gap = mine.points - brain.points;
      myHint += gap > 0 ? ` ${gap} ahead of the Brain.` : gap < 0 ? ` The Brain is ${-gap} ahead of you.` : ' Level with the Brain.';
    }
  }

  const tabs = [
    { label: 'This round', href: '/tables', active: view === 'round' },
    { label: 'Season', href: '/tables?view=season', active: view === 'season' },
    { label: 'All time', href: '/leaderboard', active: false },
  ];

  return (
    <div className="-mx-4 -mt-8 min-h-screen bg-pitch-900 px-4 pb-8 pt-6 text-chalk sm:mx-0 sm:mt-0 sm:rounded-[2rem] sm:px-6">
      <div className="mx-auto max-w-xl">
        <p className="text-sm font-semibold text-pitch-300">{subtitle}</p>
        <h1 className="mt-1 font-display text-5xl font-extrabold uppercase leading-none">Tables</h1>

        <nav aria-label="Which table" className="mt-4 grid grid-cols-3 gap-1 rounded-2xl bg-pitch-800 p-1">
          {tabs.map((t) => (
            <Link
              key={t.label}
              href={t.href}
              aria-current={t.active ? 'page' : undefined}
              className={`flex min-h-11 items-center justify-center rounded-xl text-sm font-bold ${
                t.active ? 'bg-gold text-ink' : 'text-pitch-200 hover:text-chalk'
              }`}
            >
              {t.label}
            </Link>
          ))}
        </nav>

        {view === 'round' && round && (prevRound || nextRound) && (
          <div className="mt-3 flex items-center justify-between text-sm font-bold">
            {prevRound ? (
              <Link href={`/tables?round=${prevRound.number}`} className="flex min-h-11 items-center gap-1 text-pitch-200 hover:text-chalk">
                <ChevronLeft size={18} aria-hidden="true" /> Round {prevRound.number}
              </Link>
            ) : (
              <span />
            )}
            {nextRound && (
              <Link href={`/tables?round=${nextRound.number}`} className="flex min-h-11 items-center gap-1 text-pitch-200 hover:text-chalk">
                Round {nextRound.number} <ChevronRight size={18} aria-hidden="true" />
              </Link>
            )}
          </div>
        )}

        <section className="mt-3 flex items-center gap-4 rounded-3xl bg-pitch-800 px-4 py-3.5">
          <p className="font-display text-5xl font-extrabold leading-none text-gold">{mine ? ordinal(mine.rank) : '–'}</p>
          <div className="min-w-0 flex-1">
            <p className="font-bold">{myLine}</p>
            <p className="mt-0.5 text-sm text-pitch-300">{myHint}</p>
          </div>
        </section>

        {rows.length === 0 ? (
          <div className="mt-4 rounded-3xl bg-pitch-800 p-6 text-center">
            <p className="font-bold">No results yet.</p>
            <p className="mt-1 text-sm text-pitch-300">The table fills in as the Weekly Six matches finish.</p>
            <Link href="/six" className="mt-4 inline-flex min-h-11 items-center rounded-2xl bg-gold px-5 font-bold text-ink hover:bg-gold-light">
              Make your picks
            </Link>
          </div>
        ) : (
          <ol className="mt-4 flex flex-col gap-1.5">
            {shown.map((r) => {
              const me = r.user_id !== null && r.user_id === userId;
              const tone = me ? 'bg-gold text-ink' : r.is_brain ? 'bg-coral text-coral-ink' : 'bg-pitch-800 text-chalk';
              const moveTone = me || r.is_brain ? '' : r.move && r.move > 0 ? 'text-[#9BE3B0]' : r.move && r.move < 0 ? 'text-[#FFB4A8]' : 'text-pitch-300';
              return (
                <li key={r.key} className={`grid min-h-[3.25rem] grid-cols-[1.75rem_2.25rem_2.25rem_minmax(0,1fr)_auto] items-center gap-2 rounded-2xl px-3 ${tone}`}>
                  <span className="text-center font-display text-2xl font-extrabold">{r.rank}</span>
                  <span className={`flex items-center justify-center text-xs font-extrabold ${moveTone}`}>
                    {r.move === null ? (
                      <span>New</span>
                    ) : r.move > 0 ? (
                      <span className="flex items-center" aria-label={`Up ${r.move}`}>
                        <ChevronUp size={14} strokeWidth={3} aria-hidden="true" />
                        {r.move}
                      </span>
                    ) : r.move < 0 ? (
                      <span className="flex items-center" aria-label={`Down ${-r.move}`}>
                        <ChevronDown size={14} strokeWidth={3} aria-hidden="true" />
                        {-r.move}
                      </span>
                    ) : (
                      <Minus size={14} aria-label="No change" />
                    )}
                  </span>
                  <span
                    className={`grid h-9 w-9 place-items-center rounded-full text-xs font-extrabold ${
                      me ? 'bg-ink text-gold' : r.is_brain ? 'bg-coral-ink text-coral' : 'bg-pitch-600 text-chalk'
                    }`}
                  >
                    {r.is_brain ? <Brain size={18} aria-hidden="true" /> : initials(r.display_name)}
                  </span>
                  <span className="min-w-0">
                    <span className="block truncate font-bold">{me ? 'You' : r.display_name}</span>
                    <span className="block text-xs font-semibold opacity-80">
                      {r.exact_scores} exact · {r.correct_results} results{r.big_call_points > 0 ? ` · Big Call +${r.big_call_points}` : ''}
                    </span>
                  </span>
                  <span className="font-display text-2xl font-extrabold tabular-nums">{r.points}</span>
                </li>
              );
            })}
          </ol>
        )}

        <p className="mt-4 text-center text-sm text-pitch-300">
          Only Weekly Six picks count here. Every pick you make, Six or not, still counts on the{' '}
          <Link href="/leaderboard" className="font-semibold text-gold underline-offset-2 hover:underline">
            all-time board
          </Link>
          .
        </p>
      </div>
    </div>
  );
}
