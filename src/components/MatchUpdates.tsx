'use client';

import { useEffect, useTransition } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { RefreshCw } from 'lucide-react';

// Results only change when the fixture sync runs (every 30 minutes), so a
// refresh every few minutes keeps an open tab current without re-rendering the
// page every minute.
const REFRESH_INTERVAL = 5 * 60_000;

/** Re-fetch server-rendered results while viewing match-related pages. */
export function MatchUpdates() {
  const pathname = usePathname();
  const router = useRouter();

  useEffect(() => {
    const resultsPage = pathname === '/' || pathname === '/table' || pathname === '/predictions' ||
      pathname === '/leaderboard' || pathname === '/tables' || pathname === '/six' || pathname === '/matches' || pathname.startsWith('/matches/');
    if (!resultsPage) return;

    let lastRefresh = 0;
    function refresh() {
      if (document.visibilityState !== 'visible' || !navigator.onLine) return;
      // Keep prediction entry uninterrupted while someone is editing a field.
      if (document.activeElement?.matches('input, textarea, select, [contenteditable="true"]')) return;
      const now = Date.now();
      if (now - lastRefresh < REFRESH_INTERVAL) return;
      lastRefresh = now;
      router.refresh();
    }

    // Also refresh restored/cached routes and a phone app returning to the foreground.
    refresh();
    const timer = window.setInterval(refresh, REFRESH_INTERVAL);
    document.addEventListener('visibilitychange', refresh);
    window.addEventListener('online', refresh);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', refresh);
      window.removeEventListener('online', refresh);
    };
  }, [pathname, router]);

  return null;
}

export function RefreshResults() {
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  return (
    <button
      type="button"
      onClick={() => startTransition(() => router.refresh())}
      disabled={pending}
      className="btn btn-ghost h-11 w-11 shrink-0 p-0 text-sm sm:w-auto sm:px-4"
      aria-label="Refresh match results"
    >
      <RefreshCw size={16} className={pending ? 'animate-spin' : undefined} />
      {/* Icon only on phones, so the tabs beside it keep their space. */}
      <span className="hidden sm:inline">{pending ? 'Refreshing…' : 'Refresh results'}</span>
    </button>
  );
}
