import Link from 'next/link';
import { Pencil } from 'lucide-react';
import { CollapsibleSection } from '@/components/CollapsibleSection';
import { DebriefButton } from '@/components/DebriefButton';
import { SharePredictionButton } from '@/components/SharePredictionButton';
import { TeamBadge } from '@/components/TeamBadge';
import { pointsBadge } from '@/lib/scoring';
import type { MatchWithTeams, Prediction, PredictionStyle } from '@/lib/types';
import { advancingTeam, formatKickoff, shortTeamName, stageLabel } from '@/lib/utils';

const STYLE_LABELS: Record<PredictionStyle, string> = {
  head: 'Head says',
  heart: 'Heart says',
  chaos: 'Chaos pick',
  underdog: 'Underdog pick',
  tactical: 'Tactical pick',
  vibes: 'Vibes only',
};

/** One of your picks: the match, your score next to the real one, and what it earned. */
export function PredictionRow({
  prediction,
  match,
  editable,
  competition,
}: {
  prediction: Prediction;
  match: MatchWithTeams;
  editable: boolean;
  competition?: string;
}) {
  const isFinal = match.status === 'final';
  const started = isFinal || match.status === 'live';
  const badge = isFinal ? pointsBadge(prediction.points_awarded) : null;
  const bonus = prediction.bonus_points ?? 0;
  const advance = advancingTeam(prediction.predicted_winner_team_id, match);
  const sides = [
    { team: match.home_team, score: match.home_score },
    { team: match.away_team, score: match.away_score },
  ];
  const when =
    match.status === 'live' ? 'Live' : isFinal ? 'Full time' : match.status === 'postponed' ? 'Postponed' : formatKickoff(match.kickoff_time);

  return (
    <article className="rounded-2xl bg-pitch-800 p-3.5">
      <p className="truncate text-xs font-bold text-pitch-300">
        {[competition, stageLabel(match.stage), when].filter(Boolean).join(' · ')}
      </p>

      <div className="mt-2 flex items-center gap-3">
        <div className="flex min-w-0 flex-1 flex-col gap-1.5">
          {sides.map(({ team, score }) => (
            <span key={team.id} className="flex items-center gap-2">
              <TeamBadge team={team} size="sm" />
              <span className="min-w-0 flex-1 truncate font-semibold">{shortTeamName(team.name)}</span>
              {started && <span className="w-5 text-right font-display text-xl font-bold tabular-nums">{score ?? 0}</span>}
            </span>
          ))}
        </div>
        <div className="w-16 shrink-0 rounded-xl bg-pitch-950 px-2 py-1.5 text-center">
          <p className="text-[10px] font-extrabold uppercase tracking-wide text-pitch-300">You</p>
          <p className="font-display text-2xl font-extrabold tabular-nums leading-tight text-gold">
            {prediction.predicted_home_score}-{prediction.predicted_away_score}
          </p>
        </div>
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-2 text-sm font-bold">
        {badge && <span className={`rounded-full border px-3 py-1 ${badge.cls}`}>{badge.label}</span>}
        {bonus > 0 && <span className="rounded-full bg-gold px-3 py-1 text-ink">Big Call +{bonus}</span>}
        <span className="rounded-full bg-pitch-700 px-3 py-1 text-pitch-200">{STYLE_LABELS[prediction.prediction_style]}</span>
        {advance && <span className="rounded-full bg-pitch-700 px-3 py-1 text-pitch-200">{shortTeamName(advance.name)} through</span>}
        <span className="flex-1" />
        {editable ? (
          <Link href={`/matches/${match.id}`} className="btn btn-ghost px-4 py-2 text-sm">
            <Pencil size={15} aria-hidden="true" /> Edit
          </Link>
        ) : (
          <Link href={`/matches/${match.id}`} className="inline-flex min-h-11 items-center px-1 text-sm text-gold underline-offset-2 hover:underline">
            Match
          </Link>
        )}
      </div>

      {prediction.user_reason && <p className="mt-2 text-sm text-pitch-200">&ldquo;{prediction.user_reason}&rdquo;</p>}

      {isFinal && (
        <div className="mt-2">
          <CollapsibleSection label="AI debrief and share" openLabel="Hide debrief and share">
            {prediction.ai_debrief && (
              <div className="mb-3 rounded-2xl bg-pitch-700 p-3">
                <p className="text-xs font-extrabold uppercase tracking-wide text-gold">AI debrief</p>
                <p className="mt-1 text-chalk">{prediction.ai_debrief}</p>
              </div>
            )}
            <DebriefButton predictionId={prediction.id} hasDebrief={Boolean(prediction.ai_debrief)} />
            <SharePredictionButton
              token={prediction.share_token}
              homeTeam={match.home_team.name}
              awayTeam={match.away_team.name}
              homeScore={match.home_score ?? 0}
              awayScore={match.away_score ?? 0}
              predictedHome={prediction.predicted_home_score}
              predictedAway={prediction.predicted_away_score}
              points={prediction.points_awarded}
            />
          </CollapsibleSection>
        </div>
      )}
    </article>
  );
}
