'use client';

import { useEffect, useState } from 'react';
import { Bell, Check, Loader2, Share } from 'lucide-react';
import { readPushEnv, syncPushSubscription } from '@/lib/push';
import { roundNumberAt } from '@/lib/rounds';

const KEY = 'fanbrain:alerts-asked';
/** Set by the previous prompt when it was closed; counts as one ask. */
const OLD_KEY = 'fb-push-optin-dismissed';
const MAX_ASKS = 2;

/** Tells the install prompt to step aside, since it floats over the bottom of the page. */
export const ALERTS_CARD_EVENT = 'fanbrain:alerts-card';

type Asked = { times: number; round: number };

function readAsked(): Asked {
  try {
    const stored = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<Asked> | null;
    if (stored) return { times: Number(stored.times) || 0, round: Number(stored.round) || 0 };
    return { times: localStorage.getItem(OLD_KEY) ? 1 : 0, round: 0 };
  } catch {
    return { times: 0, round: 0 };
  }
}

/**
 * Offers alerts right after a pick is saved (`active`). "Not now" hides it for
 * the rest of the round; it's offered at most twice on a device. iPhones only
 * allow alerts from the home screen app, so there it explains how to add it.
 */
export function AlertsCard({ active, className = '' }: { active: boolean; className?: string }) {
  const [view, setView] = useState<'hidden' | 'ask' | 'ios' | 'on'>('hidden');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!active) return;
    const asked = readAsked();
    if (asked.times >= MAX_ASKS || asked.round === roundNumberAt(Date.now())) return;
    const env = readPushEnv();
    // Already on, or blocked in the browser, where asking again does nothing.
    const next = env.supported ? (env.permission === 'default' ? 'ask' : null) : env.isIOS && !env.isStandalone ? 'ios' : null;
    if (!next) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setView(next);
    window.dispatchEvent(new Event(ALERTS_CARD_EVENT));
  }, [active]);

  function notNow() {
    try {
      localStorage.setItem(KEY, JSON.stringify({ times: readAsked().times + 1, round: roundNumberAt(Date.now()) }));
    } catch {
      // Storage unavailable: it's hidden for this visit only.
    }
    setView('hidden');
  }

  async function turnOn() {
    setBusy(true);
    setError(null);
    try {
      if ((await Notification.requestPermission()) !== 'granted') {
        notNow();
        return;
      }
      if (!(await syncPushSubscription())) throw new Error('subscribe failed');
      setView('on');
    } catch {
      setError('Could not turn on alerts. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  if (view === 'hidden') return null;

  if (view === 'on') {
    return (
      <p role="status" className={`flex items-center gap-2 rounded-3xl bg-pitch-700 p-4 font-bold ${className}`}>
        <Check size={18} className="shrink-0 text-gold" aria-hidden="true" /> Alerts are on for this device.
      </p>
    );
  }

  return (
    <section aria-label="Alerts" className={`rounded-3xl bg-pitch-700 p-4 ${className}`}>
      <p className="flex items-center gap-2 font-bold">
        <Bell size={18} className="shrink-0 text-gold" aria-hidden="true" /> Want to know how your picks get on?
      </p>
      <p className="mt-1 text-sm text-pitch-200">
        {view === 'ask' ? (
          "We'll send your results, a nudge before kickoff and a Weekly Six message on Mondays. Nothing else."
        ) : (
          <>
            iPhones only allow alerts from your home screen. Tap <Share size={14} className="inline align-text-bottom" aria-hidden="true" />{' '}
            Share in your browser, then <span className="font-bold text-chalk">Add to Home Screen</span>. Open FanBrain from there and turn
            alerts on in Profile.
          </>
        )}
      </p>
      {error && <p role="alert" className="mt-2 text-sm text-coral">{error}</p>}
      <div className="mt-3 flex flex-wrap gap-2">
        {view === 'ask' && (
          <button type="button" onClick={turnOn} disabled={busy} className="btn btn-primary px-4 py-2 text-sm">
            {busy && <Loader2 size={15} className="animate-spin" aria-hidden="true" />}
            {busy ? 'Turning on...' : 'Turn on alerts'}
          </button>
        )}
        <button type="button" onClick={notNow} disabled={busy} className="btn btn-ghost px-4 py-2 text-sm">
          {view === 'ask' ? 'Not now' : 'Got it'}
        </button>
      </div>
    </section>
  );
}
