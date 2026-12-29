'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Brain, Loader2, Lock, Minus, Plus, Volume2, VolumeX, Zap } from 'lucide-react';
import { AlertsCard } from '@/components/AlertsCard';
import { useAuth } from '@/components/AuthProvider';
import { TeamBadge } from '@/components/TeamBadge';
import { createClient } from '@/lib/supabase/browser';
import { pointsBadge } from '@/lib/scoring';
import { nope, setSoundEnabled, soundEnabled, swell, thunk, tick } from '@/lib/sfx';
import type { MatchWithTeams } from '@/lib/types';
import { competitionLabel, getOutcome, shortTeamName } from '@/lib/utils';

export type SixMatch = MatchWithTeams & { competition: { code: string; name: string } };

export type SixPrediction = {
  match_id: string;
  predicted_home_score: number;
  predicted_away_score: number;
  predicted_winner_team_id: string | null;
  points_awarded: number;
  bonus_points: number;
};

export type SixBrainPick = {
  match_id: string;
  predicted_home_score: number;
  predicted_away_score: number;
  is_big_call: boolean;
  quip: string | null;
  points_awarded: number;
  bonus_points: number;
};

type Pick = { home: number | null; away: number | null; advance: string | null };

const DRAFT_KEY = 'fanbrain:six-draft';
const MAX_GOALS = 15;

const dayTime = new Intl.DateTimeFormat('en-ZA', {
  weekday: 'short',
  hour: '2-digit',
  minute: '2-digit',
  timeZone: 'Africa/Johannesburg',
});

function samePick(a: Pick | undefined, b: Pick | undefined) {
  return a?.home === b?.home && a?.away === b?.away && (a?.advance ?? null) === (b?.advance ?? null);
}

function isComplete(p: Pick | undefined): p is { home: number; away: number; advance: string | null } {
  return p?.home != null && p?.away != null;
}

export function WeeklySix({
  roundId,
  matches,
  predictions,
  initialBigCall,
  brainLocked,
  brainPicks,
  clubTeamIds = [],
}: {
  roundId: string;
  matches: SixMatch[];
  predictions: SixPrediction[];
  initialBigCall: string | null;
  brainLocked: boolean;
  /** Only picks for matches that have kicked off; the database hides the rest. */
  brainPicks: SixBrainPick[];
  /** The player's favourite clubs, to flag their matches. */
  clubTeamIds?: string[];
}) {
  const { user, loading: authLoading } = useAuth();
  const signedIn = Boolean(user);
  const router = useRouter();

  const savedPicks = useMemo(() => {
    const map: Record<string, Pick> = {};
    for (const p of predictions) {
      map[p.match_id] = { home: p.predicted_home_score, away: p.predicted_away_score, advance: p.predicted_winner_team_id };
    }
    return map;
  }, [predictions]);
  const predictionByMatch = useMemo(() => new Map(predictions.map((p) => [p.match_id, p])), [predictions]);

  const [saved, setSaved] = useState<Record<string, Pick>>(savedPicks);
  const [picks, setPicks] = useState<Record<string, Pick>>(savedPicks);
  const [bigCall, setBigCall] = useState<string | null>(initialBigCall);
  const [now, setNow] = useState(() => Date.now());
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);
  const [stampKey, setStampKey] = useState(0);
  const [soundOn, setSoundOn] = useState(true);
  const [offerAlerts, setOfferAlerts] = useState(false);

  // Picks lock one by one at kickoff, so keep the clock moving while the page is open.
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    // Read once after mount: localStorage isn't available during server render.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setSoundOn(soundEnabled());
  }, []);

  // A signed-out player's picks are kept for the tab session, so signing in
  // to save them doesn't lose what they entered.
  useEffect(() => {
    if (authLoading || !signedIn) return;
    const raw = window.sessionStorage.getItem(DRAFT_KEY);
    if (!raw) return;
    window.sessionStorage.removeItem(DRAFT_KEY);
    try {
      const draft = JSON.parse(raw) as { roundId: string; picks: Record<string, Pick> };
      if (draft.roundId !== roundId) return;
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setPicks((current) => {
        const next = { ...current };
        for (const [matchId, pick] of Object.entries(draft.picks)) {
          if (!savedPicks[matchId] && matches.some((m) => m.id === matchId)) next[matchId] = pick;
        }
        return next;
      });
    } catch {
      // A malformed draft is simply dropped.
    }
  }, [authLoading, signedIn, roundId, savedPicks, matches]);

  const isLocked = (m: SixMatch) => m.status !== 'scheduled' || new Date(m.kickoff_time).getTime() <= now;
  const bigCallMatch = matches.find((m) => m.id === bigCall) ?? null;
  const bigCallLocked = Boolean(bigCallMatch && isLocked(bigCallMatch));

  const openMatches = matches.filter((m) => !isLocked(m));
  const pickedCount = matches.filter((m) => isComplete(picks[m.id])).length;
  const dirty = openMatches.filter((m) => isComplete(picks[m.id]) && !samePick(picks[m.id], saved[m.id]));
  const toGo = openMatches.filter((m) => !isComplete(picks[m.id])).length;
  const nextLock = openMatches[0] ? dayTime.format(new Date(openMatches[0].kickoff_time)) : null;
  const roundPoints = predictions.reduce((sum, p) => sum + p.points_awarded + p.bonus_points, 0);
  const anySettled = matches.some((m) => m.status === 'final' && predictionByMatch.has(m.id));
  const brainByMatch = useMemo(() => new Map(brainPicks.map((b) => [b.match_id, b])), [brainPicks]);
  const finals = matches.filter((m) => m.status === 'final');
  const youScore = finals.reduce((sum, m) => {
    const p = predictionByMatch.get(m.id);
    return sum + (p ? p.points_awarded + p.bonus_points : 0);
  }, 0);
  const brainScore = finals.reduce((sum, m) => {
    const b = brainByMatch.get(m.id);
    return sum + (b ? b.points_awarded + b.bonus_points : 0);
  }, 0);
  const gap = youScore - brainScore;

  function update(matchId: string, side: 'home' | 'away', delta: number) {
    setMessage(null);
    setPicks((current) => {
      const prev = current[matchId] ?? { home: null, away: null, advance: null };
      const other = side === 'home' ? 'away' : 'home';
      let value = prev[side];
      let otherValue = prev[other];
      if (value == null) {
        value = delta > 0 ? 1 : 0;
        otherValue ??= 0;
      } else {
        value = Math.min(MAX_GOALS, Math.max(0, value + delta));
      }
      const next = { ...prev, [side]: value, [other]: otherValue } as Pick;
      if (next.home !== next.away) next.advance = null;
      const all = { ...current, [matchId]: next };
      if (!signedIn) window.sessionStorage.setItem(DRAFT_KEY, JSON.stringify({ roundId, picks: all }));
      return all;
    });
    tick();
  }

  function chooseAdvance(matchId: string, teamId: string) {
    setPicks((current) => ({ ...current, [matchId]: { ...(current[matchId] ?? { home: 0, away: 0 }), advance: teamId } as Pick }));
    tick();
  }

  async function toggleBigCall(match: SixMatch) {
    if (!signedIn) {
      setMessage({ tone: 'error', text: 'Sign in to make a Big Call.' });
      nope();
      return;
    }
    if (bigCallLocked || isLocked(match)) {
      nope();
      return;
    }
    const previous = bigCall;
    const next = bigCall === match.id ? null : match.id;
    setBigCall(next);
    if (next) swell();
    else tick();
    const { error } = await createClient().rpc('set_big_call', { p_round_id: roundId, p_match_id: next });
    if (error) {
      setBigCall(previous);
      setMessage({ tone: 'error', text: error.message.includes('kicked off') ? error.message : 'Could not save your Big Call. Please try again.' });
      nope();
    }
  }

  async function save() {
    if (!user || dirty.length === 0) return;
    const missingAdvance = dirty.find((m) => m.is_knockout && picks[m.id]?.home === picks[m.id]?.away && !picks[m.id]?.advance);
    if (missingAdvance) {
      setMessage({ tone: 'error', text: `Pick who goes through in ${shortTeamName(missingAdvance.home_team.name)} v ${shortTeamName(missingAdvance.away_team.name)}.` });
      nope();
      return;
    }

    setSaving(true);
    setMessage(null);
    const supabase = createClient();
    const results = await Promise.all(
      dirty.map(async (m) => {
        const p = picks[m.id] as { home: number; away: number; advance: string | null };
        const fields = {
          predicted_home_score: p.home,
          predicted_away_score: p.away,
          predicted_outcome: getOutcome(p.home, p.away),
          predicted_winner_team_id: m.is_knockout && p.home === p.away ? p.advance : null,
        };
        const { error } = saved[m.id]
          ? await supabase.from('predictions').update(fields).eq('user_id', user.id).eq('match_id', m.id)
          : await supabase.from('predictions').insert({ user_id: user.id, match_id: m.id, prediction_style: 'head', ...fields });
        return { matchId: m.id, error };
      }),
    );
    setSaving(false);

    const ok = results.filter((r) => !r.error).map((r) => r.matchId);
    const failed = results.filter((r) => r.error);
    if (ok.length) {
      setSaved((current) => {
        const next = { ...current };
        for (const id of ok) next[id] = picks[id];
        return next;
      });
      setStampKey((k) => k + 1);
      thunk();
      setOfferAlerts(true);
      // The first pick of a round counts towards the round streak, which the server works out.
      if (Object.keys(saved).length === 0) router.refresh();
    }
    if (failed.length) {
      const locked = failed.some((f) => f.error?.message.toLowerCase().includes('locked'));
      setMessage({
        tone: 'error',
        text: locked
          ? 'One of those matches has kicked off, so that pick could not be saved.'
          : `${failed.length} ${failed.length === 1 ? 'pick' : 'picks'} could not be saved. Please try again.`,
      });
      nope();
    } else {
      const left = toGo;
      setMessage({
        tone: 'ok',
        text: left === 0 ? 'Locked in. You can still change a pick until its kickoff.' : `Saved. ${left} still to pick.`,
      });
    }
  }

  function toggleSound() {
    const next = !soundOn;
    setSoundEnabled(next);
    setSoundOn(next);
    if (next) tick();
  }

  const circumference = 2 * Math.PI * 26;
  const ctaLabel = !signedIn
    ? 'Join free to lock in your six'
    : dirty.length > 0
      ? toGo === 0
        ? 'Lock in my six'
        : `Save ${dirty.length} ${dirty.length === 1 ? 'pick' : 'picks'}`
      : openMatches.length === 0
        ? 'Round under way'
        : toGo === 0
          ? 'All picks locked in'
          : `Pick ${toGo} more`;
  const ctaActive = signedIn ? dirty.length > 0 && !saving : true;

  return (
    <div className="mx-auto max-w-xl font-sans text-chalk">
      <section className="flex items-center gap-4 rounded-3xl bg-pitch-800 p-4">
        <svg width="64" height="64" viewBox="0 0 64 64" role="img" aria-label={`${pickedCount} of ${matches.length} picked`} className="shrink-0">
          <circle cx="32" cy="32" r="26" fill="none" stroke="#24604A" strokeWidth="8" />
          <circle
            cx="32"
            cy="32"
            r="26"
            fill="none"
            stroke="#FFC93C"
            strokeWidth="8"
            strokeLinecap="round"
            strokeDasharray={`${(pickedCount / Math.max(matches.length, 1)) * circumference} ${circumference}`}
            transform="rotate(-90 32 32)"
            className="transition-[stroke-dasharray] duration-300 motion-reduce:transition-none"
          />
          <text x="32" y="39" textAnchor="middle" fill="#F4F1E8" className="font-display" fontWeight="800" fontSize="22">
            {pickedCount}/{matches.length}
          </text>
        </svg>
        <div className="min-w-0 flex-1">
          <p className="text-lg font-bold">
            {openMatches.length === 0
              ? anySettled
                ? `${roundPoints} ${roundPoints === 1 ? 'point' : 'points'} this round`
                : 'All six have kicked off'
              : toGo === 0
                ? 'All six picked'
                : `${toGo} ${toGo === 1 ? 'pick' : 'picks'} to go`}
          </p>
          <p className="mt-0.5 text-sm text-pitch-300">
            {nextLock ? `Each pick locks at its kickoff. Next lock: ${nextLock}.` : 'Results land here as the final whistles go.'}{' '}
            Make one match your Big Call for double points.
          </p>
        </div>
        <button
          type="button"
          onClick={toggleSound}
          aria-label={soundOn ? 'Turn sounds off' : 'Turn sounds on'}
          aria-pressed={soundOn}
          className="grid h-11 w-11 shrink-0 place-items-center self-start rounded-2xl bg-pitch-700 text-pitch-200 hover:text-chalk focus-visible:outline focus-visible:outline-2 focus-visible:outline-gold"
        >
          {soundOn ? <Volume2 size={18} /> : <VolumeX size={18} />}
        </button>
      </section>

      {finals.length > 0 && brainPicks.length > 0 ? (
        <section className="mt-3 grid grid-cols-2 gap-2.5" aria-label="You against the Brain">
          <div className="rounded-3xl bg-pitch-800 px-4 py-3">
            <p className="text-xs font-bold uppercase tracking-wide text-pitch-300">You</p>
            <p className="font-display text-5xl font-extrabold leading-none text-gold">{youScore}</p>
          </div>
          <div className="rounded-3xl bg-coral px-4 py-3 text-coral-ink">
            <p className="text-xs font-bold uppercase tracking-wide">The Brain</p>
            <p className="font-display text-5xl font-extrabold leading-none">{brainScore}</p>
          </div>
          <p className="col-span-2 text-center text-sm font-semibold text-pitch-200">
            {gap > 0
              ? `You're ${gap} ahead of the Brain so far.`
              : gap < 0
                ? `The Brain leads by ${-gap}. Still time to catch it.`
                : 'Level with the Brain so far.'}
          </p>
        </section>
      ) : (
        <section className="mt-3 flex items-center gap-3 rounded-3xl bg-coral px-4 py-3.5 text-coral-ink">
          <span className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-coral-ink text-coral">
            <Brain size={22} aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <p className="font-extrabold">{brainLocked ? 'The Brain has locked its six' : 'Can you beat the Brain?'}</p>
            <p className="text-sm font-medium">
              {brainLocked
                ? 'Each of its picks shows at kickoff. Beat its total to win the round.'
                : 'It picks three hours before the first kickoff, from the league tables. Its picks show at kickoff.'}
            </p>
          </div>
        </section>
      )}

      <ol className="mt-4 flex flex-col gap-3">
        {matches.map((m) => {
          const pick = picks[m.id];
          const locked = isLocked(m);
          const isBig = bigCall === m.id;
          const done = isComplete(pick);
          const isSaved = done && samePick(pick, saved[m.id]);
          const prediction = predictionByMatch.get(m.id);
          const settled = m.status === 'final' && prediction && saved[m.id];
          const badge = settled ? pointsBadge(prediction.points_awarded) : null;
          const showAdvance = m.is_knockout && done && pick.home === pick.away && !locked;
          const brain = brainByMatch.get(m.id);
          const teams = [
            { team: m.home_team, side: 'home' as const, value: pick?.home },
            { team: m.away_team, side: 'away' as const, value: pick?.away },
          ];
          return (
            <li
              key={m.id}
              className={`relative rounded-3xl border-2 p-3.5 transition-colors ${
                isBig ? 'border-gold bg-pitch-700' : done ? 'border-pitch-800 bg-pitch-800' : 'border-pitch-500 bg-pitch-800'
              }`}
            >
              <div className={`flex items-center gap-2 text-xs font-bold ${isBig ? 'text-gold-light' : 'text-pitch-300'}`}>
                <span className="uppercase tracking-wide">{competitionLabel(m.competition.code, m.competition.name)}</span>
                <span aria-hidden="true">·</span>
                <span>{dayTime.format(new Date(m.kickoff_time))}</span>
                {(clubTeamIds.includes(m.home_team.id) || clubTeamIds.includes(m.away_team.id)) && (
                  <span className="rounded-full bg-chalk px-2 py-0.5 text-ink">Your club</span>
                )}
                <span className="flex-1" />
                {locked && (
                  <span className="flex items-center gap-1 rounded-full bg-pitch-950 px-2 py-0.5 text-pitch-200">
                    <Lock size={12} aria-hidden="true" />
                    {m.status === 'final' ? 'Full time' : m.status === 'live' ? 'Live' : m.status === 'postponed' ? 'Postponed' : 'Locked'}
                  </span>
                )}
              </div>

              <div className="mt-2.5 grid grid-cols-[2.5rem_minmax(0,1fr)_auto] items-center gap-x-2.5 gap-y-2">
                {teams.map(({ team, side, value }) => (
                  <div key={side} className="contents">
                    <TeamBadge team={team} size="sm" />
                    <span className="truncate text-base font-bold" title={team.name}>
                      {shortTeamName(team.name)}
                      {m.status === 'final' && (
                        <span className="ml-2 font-display text-lg font-extrabold text-pitch-300">
                          {side === 'home' ? m.home_score : m.away_score}
                        </span>
                      )}
                    </span>
                    <span className="flex items-center gap-1.5">
                      {!locked && (
                        <button
                          type="button"
                          onClick={() => update(m.id, side, -1)}
                          aria-label={`One less goal for ${team.name}`}
                          className="grid h-11 w-11 place-items-center rounded-2xl bg-pitch-600 text-chalk active:scale-90 motion-reduce:active:scale-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-gold"
                        >
                          <Minus size={20} strokeWidth={3} />
                        </button>
                      )}
                      <span
                        className={`w-9 text-center font-display text-4xl font-extrabold leading-none ${done ? 'text-chalk' : 'text-pitch-400'}`}
                        aria-label={value == null ? `No score for ${team.name} yet` : `${value} for ${team.name}`}
                      >
                        {value ?? '–'}
                      </span>
                      {!locked && (
                        <button
                          type="button"
                          onClick={() => update(m.id, side, 1)}
                          aria-label={`One more goal for ${team.name}`}
                          className="grid h-11 w-11 place-items-center rounded-2xl bg-pitch-600 text-chalk active:scale-90 motion-reduce:active:scale-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-gold"
                        >
                          <Plus size={20} strokeWidth={3} />
                        </button>
                      )}
                    </span>
                  </div>
                ))}
              </div>

              {showAdvance && (
                <div className="mt-3 flex flex-wrap items-center gap-2 text-sm">
                  <span className="font-semibold text-pitch-200">Through on penalties:</span>
                  {[m.home_team, m.away_team].map((team) => (
                    <button
                      key={team.id}
                      type="button"
                      onClick={() => chooseAdvance(m.id, team.id)}
                      aria-pressed={pick?.advance === team.id}
                      className={`min-h-9 rounded-full px-3 font-bold ${pick?.advance === team.id ? 'bg-chalk text-ink' : 'bg-pitch-600 text-chalk'}`}
                    >
                      {shortTeamName(team.name)}
                    </button>
                  ))}
                </div>
              )}

              {brain && (
                <div className="mt-3 rounded-2xl bg-coral px-3 py-2 text-coral-ink">
                  <p className="text-sm font-extrabold">
                    The Brain: {brain.predicted_home_score}-{brain.predicted_away_score}
                    {brain.is_big_call ? ' · 2x Big Call' : ''}
                    {m.status === 'final' ? ` · +${brain.points_awarded + brain.bonus_points}` : ''}
                  </p>
                  {brain.quip && <p className="mt-0.5 text-sm">&ldquo;{brain.quip}&rdquo;</p>}
                </div>
              )}

              <div className="mt-3 flex items-center gap-2">
                {badge ? (
                  <span className="text-sm font-bold text-pitch-200">
                    {badge.label}
                    {prediction && prediction.bonus_points > 0 ? `, doubled to ${prediction.points_awarded + prediction.bonus_points}` : ''}
                  </span>
                ) : locked && !done ? (
                  <span className="text-sm font-semibold text-pitch-300">No pick made</span>
                ) : isSaved ? (
                  <span key={stampKey} className="inline-block animate-stamp rounded-md border-2 border-gold px-2 py-0.5 font-display text-sm font-extrabold uppercase tracking-wider text-gold motion-reduce:animate-none">
                    Saved
                  </span>
                ) : done ? (
                  <span className="text-sm font-semibold text-gold-light">Not saved yet</span>
                ) : null}
                <span className="flex-1" />
                {(!locked || isBig) && (
                  <button
                    type="button"
                    onClick={() => toggleBigCall(m)}
                    aria-pressed={isBig}
                    disabled={locked || (bigCallLocked && !isBig)}
                    className={`flex min-h-9 items-center gap-1.5 rounded-full px-3.5 py-1.5 text-sm font-extrabold transition-colors disabled:cursor-not-allowed ${
                      isBig ? 'bg-gold text-ink' : 'bg-pitch-600 text-chalk disabled:opacity-50'
                    }`}
                  >
                    <Zap size={14} aria-hidden="true" fill={isBig ? 'currentColor' : 'none'} />
                    {isBig ? '2x Big Call' : 'Make it my Big Call'}
                  </button>
                )}
              </div>
            </li>
          );
        })}
      </ol>

      <div className="mt-5 flex flex-col gap-2.5">
        {signedIn || authLoading ? (
          <button
            type="button"
            onClick={save}
            disabled={!ctaActive}
            className={`flex h-14 items-center justify-center gap-2 rounded-2xl font-display text-2xl font-extrabold uppercase tracking-wide transition-colors ${
              ctaActive ? 'bg-gold text-ink hover:bg-gold-light' : 'bg-pitch-700 text-pitch-300'
            }`}
          >
            {saving && <Loader2 size={20} className="animate-spin" aria-hidden="true" />}
            {ctaLabel}
          </button>
        ) : (
          <Link
            href="/auth?mode=signup&next=/six"
            className="flex h-14 items-center justify-center rounded-2xl bg-gold font-display text-2xl font-extrabold uppercase tracking-wide text-ink hover:bg-gold-light"
          >
            {ctaLabel}
          </Link>
        )}
        <p aria-live="polite" className={`min-h-5 text-center text-sm font-semibold ${message?.tone === 'error' ? 'text-coral' : 'text-pitch-200'}`}>
          {message?.text}
        </p>
        <AlertsCard active={offerAlerts} />
      </div>
    </div>
  );
}
