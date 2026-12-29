'use client';

import { useSyncExternalStore } from 'react';
import Link from 'next/link';
import { X } from 'lucide-react';
import type { RoundRecap } from '@/lib/round-recap';
import type { RoundStreak } from '@/lib/round-streak';
import { ordinal } from '@/lib/tables';

// The last round whose recap was closed on this device.
const KEY = 'fanbrain:round-recap-closed';
const CHANGED = 'fanbrain:round-recap-closed-changed';
let closedThisVisit = 0;

function subscribe(callback: () => void) {
  window.addEventListener('storage', callback);
  window.addEventListener(CHANGED, callback);
  return () => {
    window.removeEventListener('storage', callback);
    window.removeEventListener(CHANGED, callback);
  };
}

function closedRound(): number {
  try {
    return Math.max(closedThisVisit, Number(window.localStorage.getItem(KEY)) || 0);
  } catch {
    return closedThisVisit;
  }
}

function close(round: number) {
  closedThisVisit = round;
  try {
    window.localStorage.setItem(KEY, String(round));
  } catch {
    // Storage unavailable: it stays closed for this visit only.
  }
  window.dispatchEvent(new Event(CHANGED));
}

function brainLine(points: number, brain: number) {
  const gap = points - brain;
  if (gap > 0) return `You beat the Brain by ${gap}`;
  if (gap < 0) return `The Brain beat you by ${-gap}`;
  return 'You drew with the Brain';
}

/** Last week's Weekly Six round, summed up. Shows on Home from Monday until it's closed or the next round ends. */
export function RoundRecapCard({ recap, streak }: { recap: RoundRecap; streak: RoundStreak | null }) {
  // Unknown on the server, so nothing renders until the browser has checked.
  const closed = useSyncExternalStore(subscribe, closedRound, () => Infinity);
  if (closed >= recap.round) return null;
  const { bestCall, brainPoints } = recap;

  return (
    <section aria-labelledby="round-recap" className="rounded-3xl bg-pitch-800 p-5 sm:p-6">
      <div className="flex items-start justify-between gap-3">
        <h2 id="round-recap" className="font-display text-4xl font-extrabold uppercase leading-none">
          Your round {recap.round}
        </h2>
        <button type="button" onClick={() => close(recap.round)} aria-label="Close round recap" className="btn btn-ghost h-11 w-11 shrink-0 p-0">
          <X size={16} aria-hidden="true" />
        </button>
      </div>

      <dl className="mt-4 grid grid-cols-2 gap-2.5">
        <div className="rounded-2xl bg-pitch-700 px-4 py-3">
          <dt className="text-sm font-semibold text-pitch-200">{recap.points === 1 ? 'Point' : 'Points'}</dt>
          <dd className="font-display text-5xl font-extrabold leading-none text-gold">{recap.points}</dd>
        </div>
        <div className="rounded-2xl bg-pitch-700 px-4 py-3">
          <dt className="text-sm font-semibold text-pitch-200">Out of {recap.entrants}</dt>
          <dd className="font-display text-5xl font-extrabold leading-none">{ordinal(recap.rank)}</dd>
        </div>
      </dl>

      <ul className="mt-4 flex flex-col gap-2">
        {brainPoints !== null && (
          <li>
            <span className="font-bold">{brainLine(recap.points, brainPoints)}</span>
            <span className="text-pitch-200"> ({recap.points} to {brainPoints})</span>
          </li>
        )}
        {bestCall && (
          <li>
            <span className="font-bold">Best call: {bestCall.fixture}</span>
            <span className="block text-pitch-200">
              You said {bestCall.predicted}, it finished {bestCall.actual}. +{bestCall.points}
              {bestCall.bigCall ? ' with your Big Call' : ''}
            </span>
          </li>
        )}
        {streak && streak.current >= 2 && <li className="font-bold">{streak.current} rounds played in a row</li>}
        {recap.waiting > 0 && (
          <li className="text-sm text-pitch-300">
            {recap.waiting} {recap.waiting === 1 ? 'pick is' : 'picks are'} still waiting for a result, so this can change.
          </li>
        )}
      </ul>

      <div className="mt-5 flex flex-wrap gap-3">
        <Link href="/six" className="btn btn-primary px-5 py-2.5 text-sm">
          Play this week&apos;s six
        </Link>
        <Link href={`/tables?round=${recap.round}`} className="btn btn-ghost px-5 py-2.5 text-sm">
          Round {recap.round} table
        </Link>
      </div>
    </section>
  );
}
