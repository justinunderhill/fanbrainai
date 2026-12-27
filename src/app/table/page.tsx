import type { Metadata } from 'next';
import { SetupNotice } from '@/components/SetupNotice';
import { StandingsTabs } from '@/components/StandingsTabs';
import { TeamBadge } from '@/components/TeamBadge';
import { getActiveCompetitions, getCompetitionStandings } from '@/lib/data/public';
import { hasSupabasePublicEnv } from '@/lib/supabase/config';
import { competitionLabel, shortTeamName } from '@/lib/utils';

const title = 'The log · FanBrain AI';
const description = 'See who tops the log for every competition FanBrain covers.';

export const metadata: Metadata = {
  title,
  description,
  alternates: { canonical: '/table' },
};

export default async function TablePage({
  searchParams,
}: {
  searchParams: Promise<{ competition?: string }>;
}) {
  const { competition: selectedCode } = await searchParams;
  const supabaseConfigured = hasSupabasePublicEnv();

  if (!supabaseConfigured) {
    return <SetupNotice />;
  }

  const competitions = await getActiveCompetitions();
  const selected = (selectedCode ? competitions.find((c) => c.code === selectedCode) : undefined) ?? competitions[0];
  const rows = selected ? await getCompetitionStandings(selected.id) : [];

  const cols = [
    { key: 'played', label: 'P', wide: false },
    { key: 'won', label: 'W', wide: true },
    { key: 'drawn', label: 'D', wide: true },
    { key: 'lost', label: 'L', wide: true },
    { key: 'goals_for', label: 'GF', wide: true },
    { key: 'goals_against', label: 'GA', wide: true },
    { key: 'goal_diff', label: 'GD', wide: false },
  ] as const;
  // W, D, L, GF and GA only from the sm breakpoint up, so the log fits a phone without scrolling sideways.
  const cell = (wide: boolean) => `px-2 py-3 text-right tabular-nums sm:px-3 ${wide ? 'hidden sm:table-cell' : ''}`;

  return (
    <div className="mx-auto flex max-w-2xl flex-col gap-4">
      <div>
        <p className="text-sm font-semibold text-pitch-300">{selected ? competitionLabel(selected.code, selected.name) : 'League tables'}</p>
        <h1 className="mt-1 font-display text-5xl font-extrabold uppercase leading-none">The log</h1>
      </div>

      {competitions.length === 0 ? (
        <div className="rounded-3xl bg-pitch-800 p-6 text-center">
          <p className="font-bold">No active competitions yet.</p>
        </div>
      ) : (
        <>
          <StandingsTabs competitions={competitions} selectedId={selected?.id ?? ''} />

          {rows.length === 0 ? (
            <div className="rounded-3xl bg-pitch-800 p-6 text-center">
              <p className="font-bold">No results synced for {selected?.name} yet.</p>
            </div>
          ) : (
            <div className="overflow-hidden rounded-3xl bg-pitch-800">
              <table className="w-full text-left text-sm">
                <thead className="bg-pitch-950 text-xs font-extrabold uppercase tracking-wide text-pitch-300">
                  <tr>
                    <th className="w-10 py-3 pl-4 pr-2">#</th>
                    <th className="w-full px-2 py-3">Team</th>
                    {cols.map((c) => (
                      <th key={c.key} className={cell(c.wide)}>
                        {c.label}
                      </th>
                    ))}
                    <th className="w-14 py-3 pl-2 pr-4 text-right">Pts</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row, index) => (
                    <tr key={row.team.id} className={index % 2 === 1 ? 'bg-pitch-900/40' : ''}>
                      <td className="py-3 pl-4 pr-2 font-display text-xl font-extrabold tabular-nums">
                        <span className={index === 0 ? 'text-gold' : ''}>{index + 1}</span>
                      </td>
                      <td className="w-full max-w-0 px-2 py-3">
                        <span className="flex items-center gap-2 font-bold">
                          <TeamBadge team={row.team} size="sm" />
                          <span className="truncate">{shortTeamName(row.team.name)}</span>
                        </span>
                      </td>
                      {cols.map((c) => (
                        <td key={c.key} className={cell(c.wide)}>
                          {c.key === 'goal_diff' && row.goal_diff > 0 ? `+${row.goal_diff}` : row[c.key]}
                        </td>
                      ))}
                      <td className="py-3 pl-2 pr-4 text-right font-display text-xl font-extrabold tabular-nums text-gold">{row.points}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <p className="text-xs text-pitch-300">
            Unofficial: worked out from the results we&apos;ve synced, not the competition&apos;s own records, so no point
            deductions or postponement rules.
          </p>
        </>
      )}
    </div>
  );
}
