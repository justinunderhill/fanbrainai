import Link from 'next/link';
import type { Competition } from '@/lib/types';

/**
 * Tabs to scope /matches (and similar pages) to one competition. Only ever
 * shows in-season (is_active) competitions — a finished tournament (e.g. a
 * past World Cup) never appears here once archived, not even in a secondary
 * row, so every tab a fan sees is genuinely running right now. `liveCompetitionIds`
 * adds a pulsing dot to any tab with a match in progress this instant, so
 * "in season" and "live right now" read as two distinct, visible states.
 */
export function CompetitionFilter({
  competitions,
  selectedCode,
  basePath = '/matches',
  allLabel = 'All active',
  liveCompetitionIds,
}: {
  competitions: Competition[];
  selectedCode: string | null;
  basePath?: string;
  allLabel?: string;
  liveCompetitionIds?: Set<string>;
}) {
  const active = competitions.filter((c) => c.is_active);

  return (
    <div className="flex flex-wrap gap-2">
      <FilterTab href={basePath} active={selectedCode === null}>
        {allLabel}
      </FilterTab>
      {active.map((c) => (
        <FilterTab
          key={c.id}
          href={`${basePath}?competition=${c.code}`}
          active={selectedCode === c.code}
          live={liveCompetitionIds?.has(c.id) ?? false}
        >
          {c.name}
        </FilterTab>
      ))}
    </div>
  );
}

function FilterTab({
  href,
  active,
  live = false,
  children,
}: {
  href: string;
  active: boolean;
  live?: boolean;
  children: React.ReactNode;
}) {
  return (
    <Link
      href={href}
      aria-current={active ? 'page' : undefined}
      className={`inline-flex min-h-11 items-center gap-2 rounded-xl px-4 py-2 text-sm font-bold transition-colors ${
        active ? 'bg-gold text-ink' : 'bg-pitch-800 text-pitch-200 hover:bg-pitch-700 hover:text-chalk'
      }`}
    >
      {children}
      {live && (
        <span
          aria-label="Live now"
          className={`h-2 w-2 shrink-0 animate-pulse rounded-full ${active ? 'bg-ink' : 'bg-coral'}`}
        />
      )}
    </Link>
  );
}
