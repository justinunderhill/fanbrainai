import { NextResponse } from 'next/server';
import { buildProfilePrompt, FAN_PERSONALITY_TYPES } from '@/lib/ai/prompts';
import { generateJson } from '@/lib/ai/openai';
import { createAdminClient } from '@/lib/supabase/admin';
import { createClient } from '@/lib/supabase/server';
import { rateLimit, tooManyRequestsResponse } from '@/lib/rate-limit';

type FanProfileResponse = {
  personality_type: string;
  logic_score: number;
  chaos_score: number;
  loyalty_score: number;
  risk_score: number;
  summary: string;
};

const SCORE_KEYS = ['logic_score', 'chaos_score', 'loyalty_score', 'risk_score'] as const;

// Strict structured-output schema: the model can only return these keys, and
// personality_type is limited to the known types.
const PROFILE_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['personality_type', ...SCORE_KEYS, 'summary'],
  properties: {
    personality_type: { type: 'string', enum: [...FAN_PERSONALITY_TYPES] },
    logic_score: { type: 'integer' },
    chaos_score: { type: 'integer' },
    loyalty_score: { type: 'integer' },
    risk_score: { type: 'integer' },
    summary: { type: 'string' },
  },
};

// The most recent picks describe how the fan predicts now.
const PROFILE_PICK_LIMIT = 30;

function isFanProfileResponse(value: unknown): value is FanProfileResponse {
  if (!value || typeof value !== 'object') return false;
  const profile = value as Partial<Record<keyof FanProfileResponse, unknown>>;
  return (
    typeof profile.personality_type === 'string' &&
    typeof profile.summary === 'string' &&
    SCORE_KEYS.every((key) => typeof profile[key] === 'number')
  );
}

/** fan_profiles enforces 0–100 integers; keep a stray model value from failing the save. */
function clampScore(value: number): number {
  return Math.min(100, Math.max(0, Math.round(value)));
}

export async function POST(request: Request) {
  try {
    const body = await request.json() as { userId?: string; displayName?: string };
    const authClient = await createClient();
    const { data: auth } = await authClient.auth.getUser();

    if (!auth.user || (body.userId && body.userId !== auth.user.id)) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const userId = auth.user.id;

    const limit = rateLimit(`ai:profile:${userId}`, { limit: 6, windowMs: 60_000 });
    if (!limit.success) return tooManyRequestsResponse(limit.retryAfterSeconds);

    const supabase = createAdminClient();

    const { data: predictions } = await supabase
      .from('predictions')
      .select('predicted_home_score,predicted_away_score,predicted_outcome,prediction_style,points_awarded')
      .eq('user_id', userId)
      .order('created_at', { ascending: false })
      .limit(PROFILE_PICK_LIMIT);

    if (!predictions || predictions.length < 5) {
      return NextResponse.json({ error: 'At least five predictions are required to generate a profile.' }, { status: 400 });
    }

    const summary = predictions.map((p, i) => `${i + 1}. ${p.predicted_home_score}-${p.predicted_away_score}, outcome ${p.predicted_outcome}, style ${p.prediction_style}, points ${p.points_awarded}`).join('\n');

    let parsed: unknown;
    try {
      parsed = await generateJson(
        buildProfilePrompt({ displayName: body.displayName ?? 'This fan', predictionSummary: summary }),
        'fan_profile',
        PROFILE_SCHEMA,
      );
    } catch {
      return NextResponse.json({ error: 'AI profile response was not valid JSON.' }, { status: 502 });
    }

    if (!isFanProfileResponse(parsed)) {
      return NextResponse.json({ error: 'AI profile response was not valid.' }, { status: 502 });
    }

    const profile: FanProfileResponse = {
      personality_type: parsed.personality_type,
      logic_score: clampScore(parsed.logic_score),
      chaos_score: clampScore(parsed.chaos_score),
      loyalty_score: clampScore(parsed.loyalty_score),
      risk_score: clampScore(parsed.risk_score),
      summary: parsed.summary,
    };

    const { error: saveError } = await supabase
      .from('fan_profiles')
      .upsert({ user_id: userId, ...profile, updated_at: new Date().toISOString() });
    if (saveError) {
      return NextResponse.json({ error: 'Could not save your profile. Please try again.' }, { status: 500 });
    }

    return NextResponse.json(profile);
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Unknown error' }, { status: 500 });
  }
}
