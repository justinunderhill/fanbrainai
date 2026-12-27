import Link from 'next/link';
import type { Competition } from '@/lib/types';
import { competitionLabel } from '@/lib/utils';

/**
 * Competition switcher for the league table. Unlike CompetitionFilter
 * (/matches, which can show several competitions' fixtures at once), a table
 * only makes sense for exactly one competition at a time — so this is a plain
 * single-select tab row, active competitions only.
 */
export function StandingsTabs({ competitions, selectedId }: { competitions: Competition[]; selectedId: string }) {
  if (competitions.length <= 1) return null;

  return (
    <div className="flex flex-wrap gap-2">
      {competitions.map((c) => (
        <Link
          key={c.id}
          href={`/table?competition=${c.code}`}
          aria-current={c.id === selectedId ? 'page' : undefined}
          className={`inline-flex min-h-11 items-center rounded-xl px-4 py-2 text-sm font-bold transition-colors ${
            c.id === selectedId ? 'bg-gold text-ink' : 'bg-pitch-800 text-pitch-200 hover:bg-pitch-700 hover:text-chalk'
          }`}
        >
          {competitionLabel(c.code, c.name)}
        </Link>
      ))}
    </div>
  );
}
