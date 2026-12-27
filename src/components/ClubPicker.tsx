'use client';

import { useState } from 'react';
import Link from 'next/link';
import { Check } from 'lucide-react';
import { TeamBadge } from '@/components/TeamBadge';
import { createClient } from '@/lib/supabase/browser';
import { nope, swell, tick } from '@/lib/sfx';
import type { ClubLeague } from '@/lib/clubs';
import type { LeagueClubs } from '@/lib/data/public';
import type { Team } from '@/lib/types';
import { shortTeamName } from '@/lib/utils';


export function ClubPicker({
  leagues,
  initial,
  nextHref,
  welcome,
}: {
  leagues: LeagueClubs[];
  initial: Partial<Record<ClubLeague, string>>;
  nextHref: string;
  welcome: boolean;
}) {
  const [tab, setTab] = useState<ClubLeague>(leagues[0]?.league ?? 'PSL');
  const [picks, setPicks] = useState<Partial<Record<ClubLeague, string>>>(initial);
  const [error, setError] = useState<string | null>(null);

  const allTeams = new Map(leagues.flatMap((l) => l.teams.map((t) => [t.id, t] as const)));
  const chosen = leagues
    .map((l) => ({ league: l, team: picks[l.league] ? allTeams.get(picks[l.league]!) : undefined }))
    .filter((c): c is { league: LeagueClubs; team: Team } => Boolean(c.team));
  const hero = chosen.find((c) => c.league.league === tab) ?? chosen[0];
  const current = leagues.find((l) => l.league === tab) ?? leagues[0];

  async function choose(league: ClubLeague, teamId: string) {
    const previous = picks[league];
    const next = previous === teamId ? undefined : teamId;
    setError(null);
    setPicks((p) => ({ ...p, [league]: next }));
    if (next) swell();
    else tick();
    const { error: rpcError } = await createClient().rpc('set_club', { p_league: league, p_team_id: next ?? null });
    if (rpcError) {
      setPicks((p) => ({ ...p, [league]: previous }));
      setError('Could not save your club. Please try again.');
      nope();
    }
  }

  return (
    <div className="mx-auto max-w-xl">
      <section
        className={`flex items-center gap-4 rounded-3xl px-4 py-3.5 ${hero ? 'bg-gold text-ink' : 'bg-pitch-800 text-chalk'}`}
        aria-live="polite"
      >
        {hero ? (
          <TeamBadge team={hero.team} size="lg" />
        ) : (
          <span className="grid h-14 w-16 place-items-center rounded-2xl bg-pitch-700 font-display text-2xl font-extrabold text-pitch-300">?</span>
        )}
        <div className="min-w-0">
          <p className="text-xs font-extrabold uppercase tracking-wide opacity-80">{chosen.length ? 'Your clubs' : 'No club yet'}</p>
          <p className="truncate text-lg font-extrabold">
            {chosen.length ? chosen.map((c) => shortTeamName(c.team.name)).join(' and ') : 'Tap a club below'}
          </p>
        </div>
      </section>

      <div role="tablist" aria-label="League" className="mt-4 grid grid-cols-2 gap-1 rounded-2xl bg-pitch-800 p-1">
        {leagues.map((l) => (
          <button
            key={l.league}
            type="button"
            role="tab"
            aria-selected={tab === l.league}
            onClick={() => setTab(l.league)}
            className={`min-h-11 rounded-xl text-sm font-bold ${tab === l.league ? 'bg-gold text-ink' : 'text-pitch-200 hover:text-chalk'}`}
          >
            {l.label}
          </button>
        ))}
      </div>

      {current && (
        <ul className="mt-3 grid grid-cols-3 gap-2" aria-label={`${current.label} clubs`}>
          {current.teams.map((team) => {
            const on = picks[current.league] === team.id;
            return (
              <li key={team.id}>
                <button
                  type="button"
                  onClick={() => choose(current.league, team.id)}
                  aria-pressed={on}
                  className={`relative flex min-h-[6.5rem] w-full flex-col items-center justify-center gap-2 rounded-2xl px-1.5 py-3 text-center transition-transform active:scale-95 motion-reduce:active:scale-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-gold ${
                    on ? 'bg-chalk text-ink ring-4 ring-inset ring-gold' : 'bg-pitch-800 text-chalk hover:bg-pitch-700'
                  }`}
                >
                  {on && (
                    <span className="absolute right-2 top-2 grid h-5 w-5 place-items-center rounded-full bg-gold text-ink">
                      <Check size={13} strokeWidth={3} aria-hidden="true" />
                    </span>
                  )}
                  <TeamBadge team={team} size="md" />
                  <span className="text-[13px] font-bold leading-tight">{shortTeamName(team.name)}</span>
                </button>
              </li>
            );
          })}
        </ul>
      )}

      <p className="mt-3 min-h-5 text-center text-sm font-semibold text-coral" aria-live="polite">
        {error}
      </p>

      <div className="mt-2 flex flex-col gap-2">
        <Link
          href={nextHref}
          className="flex h-14 items-center justify-center rounded-2xl bg-gold font-display text-2xl font-extrabold uppercase tracking-wide text-ink hover:bg-gold-light"
        >
          {welcome ? 'Next: your first six' : 'Done'}
        </Link>
        {welcome && chosen.length === 0 && (
          <Link href={nextHref} className="flex min-h-11 items-center justify-center text-sm font-semibold text-pitch-200 hover:text-chalk">
            Skip for now
          </Link>
        )}
      </div>
    </div>
  );
}
