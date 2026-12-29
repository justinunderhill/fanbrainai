'use client';

import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowDown, ArrowUp, Flame, Loader2, Minus, Sparkles, Trophy, X } from 'lucide-react';
import { TeamBadge } from '@/components/TeamBadge';
import { SharePredictionButton } from '@/components/SharePredictionButton';
import { pointsBadge } from '@/lib/scoring';
import { advancingTeam } from '@/lib/utils';
import { getServerSnapshot, getSnapshot, persist, subscribe } from '@/lib/recap-store';
import type { MatchWithTeams, Prediction } from '@/lib/types';

export type RecapItem = { prediction: Prediction; match: MatchWithTeams };

type DebriefState = { text: string | null; loading: boolean; failed: boolean };

/**
 * `settled` is the fan's most recent settled picks (the server caps the list),
 * and `streak` is computed server-side over their full settled history.
 */
export function ResultsRecap({
  settled,
  rank,
  streak,
}: {
  settled: RecapItem[];
  rank: number | null;
  streak: { current: number; best: number };
}) {
  const router = useRouter();
  const stored = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
  const [dismissed, setDismissed] = useState(false);
  // Overrides for debriefs generated this session, keyed by prediction id.
  const [fetched, setFetched] = useState<Record<string, DebriefState>>({});
  // Skip confetti entirely for users who prefer reduced motion (the global CSS damping
  // would otherwise leave a frozen flash rather than no animation at all).
  const [reduceMotion, setReduceMotion] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setReduceMotion(mq.matches);
    const onChange = (e: MediaQueryListEvent) => setReduceMotion(e.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  const newly = useMemo(
    () => settled.filter((s) => !stored.seenIds.includes(s.prediction.id)),
    [settled, stored],
  );

  // Lazily generate any missing debriefs, one at a time to respect the API rate limiter.
  useEffect(() => {
    if (newly.length === 0) return;
    let cancelled = false;
    const missing = newly.filter((s) => !s.prediction.ai_debrief);

    async function run() {
      let generated = false;
      for (const { prediction } of missing) {
        if (cancelled) return;
        setFetched((d) => ({ ...d, [prediction.id]: { text: null, loading: true, failed: false } }));
        try {
          const res = await fetch('/api/ai/debrief', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ predictionId: prediction.id }),
          });
          const data = await res.json();
          if (cancelled) return;
          if (res.ok) {
            generated = true;
            setFetched((d) => ({ ...d, [prediction.id]: { text: data.text, loading: false, failed: false } }));
          } else {
            setFetched((d) => ({ ...d, [prediction.id]: { text: null, loading: false, failed: true } }));
          }
        } catch {
          if (cancelled) return;
          setFetched((d) => ({ ...d, [prediction.id]: { text: null, loading: false, failed: true } }));
        }
      }
      // Re-sync server components (My Picks) now that debriefs persisted.
      if (generated && !cancelled) router.refresh();
    }

    run();
    return () => {
      cancelled = true;
    };
  }, [newly, router]);

  const pointsBanked = useMemo(() => newly.reduce((sum, s) => sum + s.prediction.points_awarded + (s.prediction.bonus_points ?? 0), 0), [newly]);
  const hasExact = useMemo(() => newly.some((s) => s.prediction.points_awarded >= 5), [newly]);
  const rankDelta = rank != null && stored.lastRank != null ? stored.lastRank - rank : null;

  if (dismissed || newly.length === 0) return null;

  function dismiss() {
    persist({ seenIds: settled.map((s) => s.prediction.id), lastRank: rank });
    setDismissed(true);
  }

  return (
    <section className="animate-pop-in relative overflow-hidden rounded-3xl bg-pitch-800 p-5 sm:p-8">
      {hasExact && !reduceMotion && <Confetti />}
      <button
        onClick={dismiss}
        aria-label="Dismiss results recap"
        className="btn btn-ghost absolute right-4 top-4 h-11 w-11 p-0"
      >
        <X size={16} />
      </button>

      <p className="inline-flex items-center gap-2 rounded-full bg-pitch-950 px-3 py-1.5 text-sm font-bold text-pitch-200">
        <Sparkles size={16} /> Results are in
      </p>
      <h2 className="mt-3 font-display text-4xl font-extrabold uppercase leading-none sm:text-5xl">
        You banked <span className="text-gold tabular-nums">+{pointsBanked}</span> since last time
      </h2>
      {rank != null && (
        <p className="mt-3 flex items-center gap-2 text-pitch-200">
          <Trophy size={16} className="text-gold" aria-hidden="true" />
          <span className="font-bold text-chalk">You&apos;re #{rank}</span>
          {rankDelta != null && rankDelta !== 0 && (
            <span className={`inline-flex items-center gap-1 font-bold ${rankDelta > 0 ? 'text-[#9BE3B0]' : 'text-[#FFB4A8]'}`}>
              {rankDelta > 0 ? <ArrowUp size={15} /> : <ArrowDown size={15} />}
              {Math.abs(rankDelta)} since you last checked
            </span>
          )}
          {rankDelta === 0 && (
            <span className="inline-flex items-center gap-1 text-gray-400">
              <Minus size={15} /> holding steady
            </span>
          )}
        </p>
      )}
      {streak.current >= 2 && (
        <p className="mt-3 inline-flex items-center gap-2 rounded-full bg-gold px-3 py-1.5 text-sm font-bold text-ink">
          <Flame size={15} /> {streak.current} correct calls in a row
          {streak.current >= streak.best && streak.best > 2 && <span className="opacity-75">· your best yet</span>}
        </p>
      )}

      <div className="mt-6 space-y-3">
        {newly.map(({ prediction, match }) => {
          const badge = pointsBadge(prediction.points_awarded);
          const debrief: DebriefState = fetched[prediction.id] ?? {
            text: prediction.ai_debrief,
            loading: false,
            failed: false,
          };
          return (
            <div key={prediction.id} className="rounded-2xl bg-pitch-700 p-4">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                <span className="inline-flex items-center gap-2 font-bold">
                  <TeamBadge team={match.home_team} size="sm" />
                  <span className="tabular-nums">
                    {match.home_score ?? 0} – {match.away_score ?? 0}
                  </span>
                  <TeamBadge team={match.away_team} size="sm" />
                </span>
                <span className="text-sm text-pitch-200">
                  you called <span className="font-bold text-gold tabular-nums">{prediction.predicted_home_score}–{prediction.predicted_away_score}</span>
                  {(() => {
                    const advance = advancingTeam(prediction.predicted_winner_team_id, match);
                    return advance ? <span className="font-bold text-chalk"> · {advance.name} through</span> : null;
                  })()}
                </span>
                <span className={`ml-auto rounded-full border px-3 py-1 text-sm font-bold ${badge.cls}`}>{badge.label}</span>
              </div>

              {debrief?.loading && (
                <p className="mt-3 flex items-center gap-2 text-sm text-pitch-200">
                  <Loader2 size={15} className="animate-spin" /> FanBrain is breaking it down…
                </p>
              )}
              {debrief?.text && (
                <div className="mt-3 rounded-2xl bg-pitch-800 p-3">
                  <p className="text-xs font-extrabold uppercase tracking-wide text-gold">AI debrief</p>
                  <p className="mt-1 text-chalk">{debrief.text}</p>
                </div>
              )}
              {debrief?.failed && !debrief.text && (
                <Link href={`/matches/${match.id}`} className="nav-link mt-3 inline-block text-sm text-pitch-200">
                  View debrief →
                </Link>
              )}
              <SharePredictionButton
                token={prediction.share_token}
                homeTeam={match.home_team.name}
                awayTeam={match.away_team.name}
                homeScore={match.home_score ?? 0}
                awayScore={match.away_score ?? 0}
                predictedHome={prediction.predicted_home_score}
                predictedAway={prediction.predicted_away_score}
                points={prediction.points_awarded}
              />
            </div>
          );
        })}
      </div>

      <div className="mt-6 flex flex-wrap gap-3">
        <Link href="/predictions" className="btn btn-primary px-5 py-2.5 text-sm">See all my picks</Link>
        <button onClick={dismiss} className="btn btn-ghost px-5 py-2.5 text-sm">Got it</button>
      </div>
    </section>
  );
}

const CONFETTI_COLORS = ['#FFC93C', '#FFE08A', '#F4F1E8', '#A8C5B5', '#FF6B5A'];

function Confetti() {
  // Deterministic-enough scatter generated once on mount; CSS does the rest.
  const pieces = useMemo(
    () =>
      Array.from({ length: 36 }, (_, i) => ({
        left: `${(i / 36) * 100 + (i % 3) * 4}%`,
        delay: `${(i % 9) * 0.06}s`,
        color: CONFETTI_COLORS[i % CONFETTI_COLORS.length],
        rotate: `${(i * 47) % 360}deg`,
      })),
    [],
  );
  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden>
      {pieces.map((p, i) => (
        <span
          key={i}
          className="animate-confetti absolute top-0 h-2.5 w-1.5 rounded-[1px]"
          style={{ left: p.left, animationDelay: p.delay, backgroundColor: p.color, rotate: p.rotate }}
        />
      ))}
    </div>
  );
}
