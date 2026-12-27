import Link from 'next/link';
import { Brain, ChevronDown, ChevronLeft, ChevronRight, ChevronUp, Minus } from 'lucide-react';
import { ordinal, standingSummary, type RankedRow, type TableView } from '@/lib/tables';

const SHOWN_ROWS = 50;

function initials(name: string) {
  const parts = name.trim().split(/\s+/);
  return ((parts[0]?.[0] ?? '') + (parts.length > 1 ? (parts.at(-1)?.[0] ?? '') : (parts[0]?.[1] ?? ''))).toUpperCase() || '?';
}

export type TableTab = { label: string; href: string; active: boolean };

/**
 * One table screen body, shared by the Weekly Six tables, the all-time board
 * and private leagues: view tabs, optional round arrows, a "where you stand"
 * card and the ranked list (the Brain in coral, you in gold).
 */
export function StandingsView({
  tabs,
  view,
  rows,
  userId,
  roundNav,
  filters,
  empty,
  footer,
}: {
  tabs: TableTab[];
  view: TableView;
  rows: RankedRow[];
  userId: string | null;
  /** Previous and next round links for the round view. */
  roundNav?: { prev?: { number: number; href: string }; next?: { number: number; href: string } };
  /** Extra controls under the tabs (e.g. competition chips on the all-time board). */
  filters?: React.ReactNode;
  empty: { title: string; body: string; cta?: { label: string; href: string } };
  footer?: React.ReactNode;
}) {
  const { mine, line, hint } = standingSummary(rows, userId, view);
  const shown = rows.slice(0, SHOWN_ROWS);
  if (mine && !shown.includes(mine)) shown.push(mine);
  const showMove = view !== 'all';

  return (
    <>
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

      {filters && <div className="mt-3">{filters}</div>}

      {roundNav && (roundNav.prev || roundNav.next) && (
        <div className="mt-3 flex items-center justify-between text-sm font-bold">
          {roundNav.prev ? (
            <Link href={roundNav.prev.href} className="flex min-h-11 items-center gap-1 text-pitch-200 hover:text-chalk">
              <ChevronLeft size={18} aria-hidden="true" /> Round {roundNav.prev.number}
            </Link>
          ) : (
            <span />
          )}
          {roundNav.next && (
            <Link href={roundNav.next.href} className="flex min-h-11 items-center gap-1 text-pitch-200 hover:text-chalk">
              Round {roundNav.next.number} <ChevronRight size={18} aria-hidden="true" />
            </Link>
          )}
        </div>
      )}

      <section className="mt-3 flex items-center gap-4 rounded-3xl bg-pitch-800 px-4 py-3.5">
        <p className="font-display text-5xl font-extrabold leading-none text-gold">{mine ? ordinal(mine.rank) : '–'}</p>
        <div className="min-w-0 flex-1">
          <p className="font-bold">{line}</p>
          <p className="mt-0.5 text-sm text-pitch-300">{hint}</p>
        </div>
      </section>

      {rows.length === 0 ? (
        <div className="mt-4 rounded-3xl bg-pitch-800 p-6 text-center">
          <p className="font-bold">{empty.title}</p>
          <p className="mt-1 text-sm text-pitch-300">{empty.body}</p>
          {empty.cta && (
            <Link href={empty.cta.href} className="btn btn-primary mt-4 px-5 py-2.5">
              {empty.cta.label}
            </Link>
          )}
        </div>
      ) : (
        <ol className="mt-4 flex flex-col gap-1.5">
          {shown.map((r) => {
            const me = r.user_id !== null && r.user_id === userId;
            const tone = me ? 'bg-gold text-ink' : r.is_brain ? 'bg-coral text-coral-ink' : 'bg-pitch-800 text-chalk';
            const moveTone =
              me || r.is_brain ? '' : r.move && r.move > 0 ? 'text-[#9BE3B0]' : r.move && r.move < 0 ? 'text-[#FFB4A8]' : 'text-pitch-300';
            const detail = [
              `${r.exact_scores} exact`,
              `${r.correct_results} results`,
              view === 'all' ? `${r.picks_scored} picks` : null,
              r.big_call_points > 0 ? `Big Call +${r.big_call_points}` : null,
            ]
              .filter(Boolean)
              .join(' · ');
            return (
              <li
                key={r.key}
                className={`grid min-h-[3.25rem] items-center gap-2 rounded-2xl px-3 ${tone} ${
                  showMove ? 'grid-cols-[1.75rem_2.25rem_2.25rem_minmax(0,1fr)_auto]' : 'grid-cols-[1.75rem_2.25rem_minmax(0,1fr)_auto]'
                }`}
              >
                <span className="text-center font-display text-2xl font-extrabold">{r.rank}</span>
                {showMove && (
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
                )}
                <span
                  className={`grid h-9 w-9 place-items-center rounded-full text-xs font-extrabold ${
                    me ? 'bg-ink text-gold' : r.is_brain ? 'bg-coral-ink text-coral' : 'bg-pitch-600 text-chalk'
                  }`}
                >
                  {r.is_brain ? <Brain size={18} aria-hidden="true" /> : initials(r.display_name)}
                </span>
                <span className="min-w-0">
                  <span className="block truncate font-bold">{me ? 'You' : r.display_name}</span>
                  <span className="block truncate text-xs font-semibold opacity-80">{detail}</span>
                </span>
                <span className="font-display text-2xl font-extrabold tabular-nums">{r.points}</span>
              </li>
            );
          })}
        </ol>
      )}

      {footer && <div className="mt-4 text-center text-sm text-pitch-300">{footer}</div>}
    </>
  );
}
