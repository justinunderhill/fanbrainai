'use client';

import { useRef, useState } from 'react';
import Link from 'next/link';
import { ArrowRight, Flame, Loader2, Sparkles } from 'lucide-react';
import type { MatchWithTeams, Prediction, PredictionStyle } from '@/lib/types';
import { AlertsCard } from '@/components/AlertsCard';
import { SignInToPredictPanel } from '@/components/SignInToPredictPanel';
import { TeamBadge } from '@/components/TeamBadge';
import { useAuth } from '@/components/AuthProvider';
import { createClient } from '@/lib/supabase/browser';
import { getOutcome, stageLabel } from '@/lib/utils';

const styles: { value: PredictionStyle; label: string }[] = [
  { value: 'head', label: 'Head says' },
  { value: 'heart', label: 'Heart says' },
  { value: 'chaos', label: 'Chaos pick' },
  { value: 'underdog', label: 'Underdog pick' },
  { value: 'tactical', label: 'Tactical pick' },
  { value: 'vibes', label: 'Vibes only' },
];

function getPredictionErrorMessage(errorMessage?: string) {
  if (!errorMessage) return 'Could not save your prediction. Please try again.';

  const normalized = errorMessage.toLowerCase();

  if (normalized.includes('jwt') || normalized.includes('not authenticated') || normalized.includes('unauthorized')) {
    return 'Please sign in again before saving your prediction.';
  }

  if (normalized.includes('permission denied') || normalized.includes('row-level security')) {
    return 'Could not save your prediction because the database rejected the write. Please refresh and try again.';
  }

  if (normalized.includes('predictions are locked')) {
    return 'Predictions are locked for this match.';
  }

  if (normalized.includes('duplicate key')) {
    return 'You already have a prediction for this match. Refresh and try updating it again.';
  }

  return 'Could not save your prediction. Please check the scores and try again.';
}

export function PredictionForm({
  match,
  initialPrediction = null,
  nextMatch = null,
}: {
  match: MatchWithTeams;
  initialPrediction?: Prediction | null;
  nextMatch?: MatchWithTeams | null;
}) {
  const { loading: authLoading, user: authUser } = useAuth();
  const isEditing = Boolean(initialPrediction);
  // Seed from the existing pick (lazy initializers run once, so no flash).
  const [homeScore, setHomeScore] = useState(() => initialPrediction?.predicted_home_score ?? 1);
  const [awayScore, setAwayScore] = useState(() => initialPrediction?.predicted_away_score ?? 1);
  // Which team the fan calls to advance on penalties; only meaningful for a level
  // knockout pick (the toggle below). Seeded from the existing pick.
  const [advanceTeamId, setAdvanceTeamId] = useState<string | null>(() => initialPrediction?.predicted_winner_team_id ?? null);
  const [predictionStyle, setPredictionStyle] = useState<PredictionStyle>(() => initialPrediction?.prediction_style ?? 'head');
  const [reason, setReason] = useState(() => initialPrediction?.user_reason ?? '');
  const [aiVerdict, setAiVerdict] = useState<string | null>(initialPrediction?.ai_verdict ?? null);
  const [aiRoast, setAiRoast] = useState<string | null>(initialPrediction?.ai_roast ?? null);
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  // Once a pick is saved we surface "what's next" navigation so the user isn't
  // stranded on this page with only the top nav to escape.
  const [saved, setSaved] = useState(isEditing);
  // Whether this user already has a row for the match. Seeded from the server
  // (initialPrediction) and flipped after the first insert, so saving doesn't
  // need an extra "does a row exist?" round trip first.
  const [hasRow, setHasRow] = useState(isEditing);
  // Flips true only after a brand-new prediction is saved, which is when we offer
  // alerts (AlertsCard checks support and earlier answers itself).
  const [offerPush, setOfferPush] = useState(false);
  const [renderedAt] = useState(() => Date.now());
  // The score/style the current verdict was generated for, so an edit that only
  // touches the reason text doesn't burn an AI call (and the rate limit).
  const lastVerdictPick = useRef(
    initialPrediction?.ai_verdict
      ? {
          home: initialPrediction.predicted_home_score,
          away: initialPrediction.predicted_away_score,
          style: initialPrediction.prediction_style,
        }
      : null,
  );

  // A level knockout pick needs a winner — in the knockouts a draw can't stand, so we ask
  // who goes through on penalties. Hidden for group/league games and decisive scorelines.
  const showAdvanceToggle = match.is_knockout && homeScore === awayScore;
  const advanceMissing = showAdvanceToggle && !advanceTeamId;

  async function submitPrediction() {
    setLoading(true);
    setMessage(null);
    setAiVerdict(null);
    setAiRoast(null);

    if (!authUser) {
      setMessage('Please sign in again before saving your prediction.');
      setLoading(false);
      return;
    }

    if (advanceMissing) {
      setMessage('Pick who goes through on penalties — a draw can’t stand in the knockouts.');
      setLoading(false);
      return;
    }

    const supabase = createClient();

    const predictionFields = {
      predicted_home_score: homeScore,
      predicted_away_score: awayScore,
      predicted_outcome: getOutcome(homeScore, awayScore),
      // Only persist an advance pick for a level knockout call; clear it otherwise so a
      // pick edited from a draw to a decisive score doesn't keep a stale winner.
      predicted_winner_team_id: showAdvanceToggle ? advanceTeamId : null,
      prediction_style: predictionStyle,
      user_reason: reason,
    };

    const updateExisting = () => supabase
      .from('predictions')
      .update(predictionFields)
      .eq('user_id', authUser.id)
      .eq('match_id', match.id);

    let isNewPick = false;
    let { error } = hasRow
      ? await updateExisting()
      : await supabase.from('predictions').insert({ user_id: authUser.id, match_id: match.id, ...predictionFields });
    if (!hasRow) {
      if (error?.message.toLowerCase().includes('duplicate key')) {
        // Saved from another tab or device since this page loaded.
        ({ error } = await updateExisting());
      } else if (!error) {
        isNewPick = true;
      }
    }

    if (error) {
      setMessage(getPredictionErrorMessage(error.message));
      setLoading(false);
      return;
    }

    setHasRow(true);
    setSaved(true);
    // A brand-new pick is the moment to offer result alerts.
    if (isNewPick) setOfferPush(true);

    // Only (re)generate the AI verdict when the score or style actually changed.
    // Editing just the reason text keeps the existing verdict and saves a call.
    const previous = lastVerdictPick.current;
    const pickChanged =
      !previous ||
      previous.home !== homeScore ||
      previous.away !== awayScore ||
      previous.style !== predictionStyle;

    if (!pickChanged) {
      setMessage('Prediction updated.');
      setLoading(false);
      return;
    }

    // The route judges the pick as saved above and stores the verdict itself.
    const verdictResponse = await fetch('/api/ai/verdict', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ matchId: match.id }),
    });
    const verdict = await verdictResponse.json();
    if (!verdictResponse.ok) {
      setMessage(verdict.error ?? 'Prediction saved, but FanBrain could not generate a verdict.');
      setLoading(false);
      return;
    }

    setAiVerdict(verdict.text ?? null);
    if (verdict.text) {
      lastVerdictPick.current = { home: homeScore, away: awayScore, style: predictionStyle };
    }

    setMessage(
      isEditing
        ? 'Prediction updated. FanBrain has re-judged your call.'
        : 'Prediction saved. FanBrain has judged your football brain.',
    );
    setLoading(false);
  }

  async function roastPrediction() {
    setLoading(true);
    setMessage(null);
    const roastResponse = await fetch('/api/ai/roast', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ matchId: match.id, homeScore, awayScore, predictionStyle }),
    });
    const roast = await roastResponse.json();
    if (!roastResponse.ok) {
      setMessage(roast.error ?? 'Could not generate a roast.');
      setLoading(false);
      return;
    }

    // The route stores the roast itself when it matches the saved pick.
    setAiRoast(roast.text ?? null);
    setLoading(false);
  }

  const locked = new Date(match.kickoff_time).getTime() <= renderedAt;

  if (!authLoading && !authUser) {
    return <SignInToPredictPanel returnTo={`/matches/${match.id}`} />;
  }

  if (locked) {
    if (!initialPrediction) {
      return <div className="rounded-3xl bg-pitch-800 p-5 text-pitch-200">Predictions closed at kickoff for this match.</div>;
    }
    const styleLabel = styles.find((s) => s.value === initialPrediction.prediction_style)?.label ?? initialPrediction.prediction_style;
    return (
      <section className="rounded-3xl bg-pitch-800 p-4 sm:p-5">
        <div className="flex items-center justify-between">
          <h2 className="font-display text-3xl font-extrabold uppercase leading-none">Your pick</h2>
          <span className="rounded-full bg-pitch-950 px-3 py-1 text-xs font-bold uppercase tracking-wide text-pitch-200">Locked</span>
        </div>
        <p className="mt-1 text-sm text-pitch-300">Picks closed at kickoff. Here&apos;s what you called.</p>
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <span className="font-display text-5xl font-extrabold tabular-nums text-gold">{initialPrediction.predicted_home_score} – {initialPrediction.predicted_away_score}</span>
          <span className="rounded-full bg-pitch-700 px-3 py-1 text-sm font-bold">{styleLabel}</span>
          {(() => {
            const advanceTeam = [match.home_team, match.away_team].find((t) => t.id === initialPrediction.predicted_winner_team_id);
            return advanceTeam ? (
              <span className="rounded-full bg-pitch-700 px-3 py-1 text-sm font-bold">{advanceTeam.name} to advance</span>
            ) : null;
          })()}
        </div>
        {initialPrediction.user_reason && <p className="mt-3 text-sm text-pitch-200">&ldquo;{initialPrediction.user_reason}&rdquo;</p>}
        {aiVerdict && <div className="mt-4 rounded-2xl bg-pitch-700 p-4"><p className="text-xs font-extrabold uppercase tracking-wide text-gold">AI verdict</p><p className="mt-1.5 text-chalk">{aiVerdict}</p></div>}
        {aiRoast && <div className="mt-4 rounded-2xl bg-pitch-700 p-4"><p className="text-xs font-extrabold uppercase tracking-wide text-coral">Roast</p><p className="mt-1.5 text-chalk">{aiRoast}</p></div>}
        <div className="mt-5 flex flex-wrap gap-3">
          <Link href="/matches" className="btn btn-primary px-5 py-3">
            Pick another match
            <ArrowRight size={18} />
          </Link>
          <Link href="/predictions" className="btn btn-ghost px-5 py-3">View your predictions</Link>
        </div>
      </section>
    );
  }

  return (
    <section className="rounded-3xl bg-pitch-800 p-4 sm:p-5">
      <h2 className="font-display text-3xl font-extrabold uppercase leading-none">{isEditing ? 'Update your prediction' : 'Make your prediction'}</h2>
      <p className="mb-5 mt-1 text-sm text-pitch-200">
        {isEditing
          ? `You called ${initialPrediction!.predicted_home_score}–${initialPrediction!.predicted_away_score}. Tweak it before kickoff and FanBrain will re-react.`
          : 'Pick the score, choose your fan-brain mode, and let AI react.'}
      </p>

      <div className="grid grid-cols-2 gap-4">
        <ScoreStepper team={match.home_team} value={homeScore} onChange={setHomeScore} />
        <ScoreStepper team={match.away_team} value={awayScore} onChange={setAwayScore} />
      </div>

      {showAdvanceToggle && (
        <div className="mt-4 rounded-2xl bg-pitch-700 p-4">
          <p className="text-sm font-bold">{stageLabel(match.stage)}: who goes through on penalties?</p>
          <p className="mt-1 text-xs text-pitch-300">A draw can’t stand in the knockouts. Call the shootout to keep your pick alive.</p>
          <div className="mt-3 grid grid-cols-2 gap-2" role="group" aria-label="Who advances on penalties">
            {[match.home_team, match.away_team].map((team) => {
              const selected = advanceTeamId === team.id;
              return (
                <button
                  key={team.id}
                  type="button"
                  onClick={() => setAdvanceTeamId(team.id)}
                  aria-pressed={selected}
                  className={`chip flex min-h-11 items-center justify-center gap-2 rounded-2xl border-2 px-3 py-2 text-sm font-bold ${
                    selected
                      ? 'border-gold bg-gold text-ink'
                      : 'border-pitch-600 bg-pitch-800 text-chalk hover:border-gold/60'
                  }`}
                >
                  <TeamBadge team={team} size="sm" />
                  <span className="truncate">{team.name}</span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-3" role="group" aria-label="Prediction style">
        {styles.map((item) => {
          const selected = predictionStyle === item.value;
          return (
            <button
              key={item.value}
              type="button"
              onClick={() => setPredictionStyle(item.value)}
              aria-pressed={selected}
              className={`chip min-h-11 rounded-2xl border-2 px-3 py-2 text-sm font-bold ${
                selected
                  ? 'border-gold bg-gold text-ink'
                  : 'border-pitch-600 bg-pitch-700 text-chalk hover:border-gold/60'
              }`}
            >
              {item.label}
            </button>
          );
        })}
      </div>

      <textarea value={reason} onChange={(e) => setReason(e.target.value)} aria-label="Why this pick? (optional)" placeholder="Optional: explain your pick in one sentence..." className="input-game mt-4 min-h-24 w-full rounded-2xl border-2 border-pitch-600 bg-pitch-950 px-4 py-3 text-sm text-chalk placeholder:text-pitch-400" />

      <div className="mt-4 flex flex-wrap gap-3">
        <button disabled={loading || advanceMissing} onClick={submitPrediction} className="btn btn-primary px-6 py-3">
          {loading && <Loader2 size={18} className="animate-spin" />}
          {loading ? 'Saving...' : isEditing ? 'Update prediction' : 'Save prediction'}
        </button>
        {!saved && (
          <button disabled={loading} onClick={roastPrediction} className="btn btn-ghost px-6 py-3">
            <Flame size={18} />
            Roast my pick
          </button>
        )}
      </div>

      {message && <p className="mt-4 animate-slide-up text-sm text-gray-300">{message}</p>}
      {aiVerdict && <div className="mt-4 animate-pop-in rounded-2xl bg-pitch-700 p-4"><p className="text-xs font-extrabold uppercase tracking-wide text-gold">AI verdict</p><p className="mt-1.5 text-chalk">{aiVerdict}</p></div>}
      {aiRoast && <div className="mt-4 animate-pop-in rounded-2xl bg-pitch-700 p-4"><p className="text-xs font-extrabold uppercase tracking-wide text-coral">Roast</p><p className="mt-1.5 text-chalk">{aiRoast}</p></div>}

      {saved && (
        <div className="mt-5 animate-slide-up rounded-2xl bg-pitch-700 p-4">
          <p className="flex items-center gap-2 text-sm font-extrabold text-gold">
            <Sparkles size={16} /> What next?
          </p>
          <p className="mt-1 text-sm text-pitch-200">
            {nextMatch
              ? `Keep the loop moving with ${nextMatch.home_team.name} vs ${nextMatch.away_team.name}.`
              : 'Your pick is saved. Check your list or browse the match schedule.'}
          </p>
          <div className="mt-4 flex flex-wrap gap-3">
            <Link href={nextMatch ? `/matches/${nextMatch.id}` : '/matches'} className="btn btn-primary px-5 py-3">
              {nextMatch ? 'Predict next match' : 'Pick another match'}
              <ArrowRight size={18} />
            </Link>
            {!aiRoast && (
              <button disabled={loading} onClick={roastPrediction} className="btn btn-ghost px-5 py-3">
                {loading ? <Loader2 size={18} className="animate-spin" /> : <Flame size={18} />}
                Roast this pick
              </button>
            )}
            <Link href="/predictions" className="btn btn-ghost px-5 py-3">View picks</Link>
          </div>
        </div>
      )}

      <AlertsCard active={offerPush} className="mt-4" />
    </section>
  );
}

function ScoreStepper({
  team,
  value,
  onChange,
}: {
  team: MatchWithTeams['home_team'];
  value: number;
  onChange: (next: number) => void;
}) {
  const clamp = (next: number) => Math.max(0, Math.min(15, next));
  const label = team.name;

  return (
    <div className="space-y-2">
      <span className="flex min-w-0 items-center gap-2 text-sm font-semibold text-pitch-200">
        <TeamBadge team={team} size="sm" />
        <span className="truncate">{label}</span>
      </span>
      <div className="flex items-center justify-between gap-2 rounded-2xl bg-pitch-950 p-2">
        <button
          type="button"
          aria-label={`Decrease ${label} score`}
          onClick={() => onChange(clamp(value - 1))}
          disabled={value <= 0}
          className="btn btn-ghost h-11 w-11 shrink-0 text-2xl leading-none"
        >
          −
        </button>
        <span key={value} className="animate-pop min-w-[1.5ch] text-center font-display text-5xl font-extrabold tabular-nums">{value}</span>
        <button
          type="button"
          aria-label={`Increase ${label} score`}
          onClick={() => onChange(clamp(value + 1))}
          disabled={value >= 15}
          className="btn btn-primary h-11 w-11 shrink-0 text-2xl leading-none"
        >
          +
        </button>
      </div>
    </div>
  );
}
