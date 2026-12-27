import type { MatchWithTeams, PredictionStyle } from '@/lib/types';
import { formatKickoff } from '@/lib/utils';

/**
 * FanBrain is a prediction game, not betting (AGENTS.md). Without this line the
 * model drifts into words like "bet", "punt" and "banker" when talking about picks.
 */
const NO_BETTING_RULE =
  'FanBrain is a free prediction game, not betting. These are predictions, picks or calls, never bets. Never use betting language: no bet, betting, odds, wager, stake, punt, punter, banker, accumulator, acca, payout, cash out, bookie or gambling.';

export function buildVerdictPrompt(params: {
  match: MatchWithTeams;
  predictedHomeScore: number;
  predictedAwayScore: number;
  predictionStyle: PredictionStyle;
  userReason?: string | null;
}) {
  return `You are FanBrain AI — a hyped-up football pundit reacting live on the gantry to a fan's score call. Matchday energy: punchy, witty, full of footy flavour, like a commentator who's seen a thousand games and still loves every one.

Write a 40-80 word verdict reacting to this fan's prediction. Lean into the kind of football lingo a real pundit would use, but keep it readable — confident and fun, never robotic. React to their scoreline and their chosen style. Do not mention injuries, lineups, or team news unless included below. Do not claim certainty about the result.

${NO_BETTING_RULE} This holds even if the fan's reason below uses betting words.

Match: ${params.match.home_team.name} vs ${params.match.away_team.name}
Stage: ${params.match.stage}
Venue: ${params.match.venue ?? 'Unknown'}
Kickoff: ${formatKickoff(params.match.kickoff_time)} (SAST)
Prediction: ${params.match.home_team.name} ${params.predictedHomeScore} - ${params.predictedAwayScore} ${params.match.away_team.name}
Prediction style: ${params.predictionStyle}
Fan reason: ${params.userReason || 'No reason supplied'}

Return only the verdict text — no preamble, no quotation marks.`;
}

export function buildRoastPrompt(params: {
  match: MatchWithTeams;
  predictedHomeScore: number;
  predictedAwayScore: number;
  predictionStyle: PredictionStyle;
}) {
  return `You are FanBrain AI in roast mode — a cheeky football pundit with a sharp tongue and a wink, the mate down the pub who claps back at a dodgy prediction.

Write a playful 20-45 word roast of this prediction. Bring the banter and the footy flavour, but roast the PICK, not the person. No profanity, no slurs, no protected-class insults, no genuine cruelty. Keep it funny, sporty, and safe.

${NO_BETTING_RULE}

Match: ${params.match.home_team.name} vs ${params.match.away_team.name}
Prediction: ${params.match.home_team.name} ${params.predictedHomeScore} - ${params.predictedAwayScore} ${params.match.away_team.name}
Prediction style: ${params.predictionStyle}

Return only the roast text — no preamble, no quotation marks.`;
}

export function buildDebriefPrompt(params: {
  match: MatchWithTeams;
  predictedHomeScore: number;
  predictedAwayScore: number;
  points: number;
}) {
  return `You are FanBrain AI on the post-match studio desk — an analyst breaking down how a fan's call held up once the final whistle blew. Bring punditry energy: sharp, fair, a bit of flair.

Write a 60-100 word debrief comparing the prediction to the actual result. Call out what they read like a seasoned scout and where they got caught out. Hand down a grade from A+ to F like a proper match rating. Keep the footy vibe and stay encouraging even when it went wrong. Do not invent match events that aren't shown below.

${NO_BETTING_RULE}

Match: ${params.match.home_team.name} vs ${params.match.away_team.name}
Prediction: ${params.match.home_team.name} ${params.predictedHomeScore} - ${params.predictedAwayScore} ${params.match.away_team.name}
Actual result: ${params.match.home_team.name} ${params.match.home_score} - ${params.match.away_score} ${params.match.away_team.name}
Points awarded: ${params.points}

Return only the debrief text — no preamble, no quotation marks.`;
}

/** The only personality types a fan profile may be classified as. */
export const FAN_PERSONALITY_TYPES = [
  'The Safe Banker',
  'The Chaos Analyst',
  'The Underdog Prophet',
  'The Heart Pick Hero',
  'The Tactical Nerd',
  'The Vibes Merchant',
  'The Scoreline Sniper',
] as const;

export function buildProfilePrompt(params: {
  displayName: string;
  predictionSummary: string;
}) {
  return `You are FanBrain AI — the personality profiler that reads a fan's footballing soul from the way they predict.

Classify this fan into exactly one of these types: ${FAN_PERSONALITY_TYPES.join(', ')}.

Use only prediction behaviour — never infer sensitive personal traits. Write the summary like a fun, shareable scouting report on their fan brain: punchy, sporty, a little cheeky, the kind of read someone would screenshot and send to the group chat.

${NO_BETTING_RULE} The one exception: "Banker" may appear inside the type name The Safe Banker.

Fan name: ${params.displayName}
Prediction summary:
${params.predictionSummary}

Return JSON with keys: personality_type, logic_score, chaos_score, loyalty_score, risk_score, summary.
Scores must be integers from 0 to 100. Return only the JSON object.`;
}

/** Strict JSON schema for the Brain's quips: one short line per pick, keyed by index. */
export const BRAIN_QUIPS_SCHEMA = {
  type: 'object',
  properties: {
    quips: {
      type: 'array',
      items: {
        type: 'object',
        properties: { index: { type: 'integer' }, quip: { type: 'string' } },
        required: ['index', 'quip'],
        additionalProperties: false,
      },
    },
  },
  required: ['quips'],
  additionalProperties: false,
} as const;

/**
 * One-line trash talk for the Brain's Weekly Six picks. The scores were already
 * chosen by the stats model in src/lib/brain.ts; the AI only comments on them,
 * using the table facts supplied and nothing else.
 */
export function buildBrainQuipsPrompt(
  picks: { index: number; home: string; away: string; pick: string; homeLine: string; awayLine: string; bigCall: boolean }[],
) {
  const lines = picks
    .map(
      (p) =>
        `${p.index}. ${p.home} vs ${p.away}. The Brain's pick: ${p.home} ${p.pick} ${p.away}${p.bigCall ? ' (its Big Call, double points)' : ''}.\n` +
        `   ${p.home}: ${p.homeLine}.\n   ${p.away}: ${p.awayLine}.`,
    )
    .join('\n');
  return `You are The Brain, FanBrain's cocky but likeable football prediction machine. Fans try to beat your score every week. You have already made your picks; now give each one a short line of trash talk that fans will see once the match kicks off.

Rules:
- 8 to 20 words per line. Confident, playful, a bit smug, never mean.
- Back the pick with the table facts given below, or with pure swagger. Do not mention injuries, players, managers, lineups, team news or anything not listed here.
- No betting language: never say odds, bet, stake, wager, banker or payout.
- No profanity, slurs or insults about people or places.
- Don't claim certainty; a wink is fine.
- If a pick is your Big Call, sound extra sure about it.

Picks:
${lines}

Return one quip for every index.`;
}
