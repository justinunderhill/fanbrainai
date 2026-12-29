import { CalendarCheck } from 'lucide-react';
import type { RoundStreak } from '@/lib/round-streak';

function hint({ current, thisRound, month, freeMissUsed, comeback, restored }: RoundStreak) {
  if (comeback !== null) {
    return thisRound === 'open'
      ? `Make a pick this round and your streak of ${comeback} comes back.`
      : `Play the next round and your streak of ${comeback} comes back.`;
  }
  if (restored) return 'Your old streak is back. This only works once, so keep it going.';
  if (current === 0) {
    return thisRound === 'open' ? 'Make a pick this round to start a new streak.' : 'Play the next round to start a new streak.';
  }
  if (thisRound === 'open') {
    return freeMissUsed
      ? `Make a pick this round to keep it. Your free miss for ${month} is used.`
      : `Make a pick this round to reach ${current + 1}.`;
  }
  return freeMissUsed
    ? `Your free miss for ${month} is used, so play every round left this month.`
    : 'You can miss one round a month without losing it.';
}

/** Weekly Six rounds played in a row. Hidden until the player has played one. */
export function RoundStreakCard({ streak }: { streak: RoundStreak | null }) {
  if (!streak || streak.best === 0) return null;
  const { current, best, comeback, restored } = streak;
  return (
    <section aria-label="Round streak" className="flex items-center gap-3 rounded-3xl bg-pitch-800 px-4 py-3">
      <CalendarCheck size={24} className="shrink-0 text-gold" aria-hidden="true" />
      <div className="min-w-0 flex-1">
        <p className="font-bold">
          {comeback !== null || restored ? 'Welcome back! ' : ''}
          {comeback !== null ? '' : current === 0 ? 'No round streak' : current === 1 ? '1 round played' : `${current} rounds played in a row`}
          {comeback === null && best > current && <span className="font-semibold text-pitch-300"> · best {best}</span>}
        </p>
        <p className="text-sm text-pitch-300">{hint(streak)}</p>
      </div>
    </section>
  );
}
