/**
 * Podium colouring for leaderboard positions (0-based index). `glow` adds the
 * soft gold halo the public leaderboard uses on first place.
 */
export function rankTone(index: number, { glow = false }: { glow?: boolean } = {}) {
  if (index === 0) {
    return `border-amber-300/45 bg-amber-300/12 text-amber-100${glow ? ' shadow-[0_0_34px_rgba(251,191,36,0.18)]' : ''}`;
  }
  if (index === 1) return 'border-sky-200/35 bg-sky-300/10 text-sky-100';
  if (index === 2) return 'border-orange-300/35 bg-orange-300/10 text-orange-100';
  return 'border-white/10 bg-white/[0.03] text-gray-200';
}
