import { NextResponse } from 'next/server';
import { buildVerdictPrompt } from '@/lib/ai/prompts';
import { generateText } from '@/lib/ai/openai';
import { createAdminClient } from '@/lib/supabase/admin';
import { createClient } from '@/lib/supabase/server';
import { rateLimit, tooManyRequestsResponse } from '@/lib/rate-limit';
import type { MatchWithTeams, PredictionStyle } from '@/lib/types';

/**
 * Judges the caller's saved prediction for a match and stores the verdict on
 * it. The verdict is built from the pick as saved in the database (not from the
 * request body), and written server-side, so the stored "AI verdict" is always
 * the model's output for the pick it describes.
 */
export async function POST(request: Request) {
  try {
    const authClient = await createClient();
    const { data: auth } = await authClient.auth.getUser();
    if (!auth.user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const limit = rateLimit(`ai:verdict:${auth.user.id}`, { limit: 15, windowMs: 60_000 });
    if (!limit.success) return tooManyRequestsResponse(limit.retryAfterSeconds);

    const body = await request.json() as { matchId?: string };
    if (!body.matchId) return NextResponse.json({ error: 'matchId is required.' }, { status: 400 });

    const supabase = createAdminClient();
    const [predictionResult, matchResult] = await Promise.all([
      supabase
        .from('predictions')
        .select('id, predicted_home_score, predicted_away_score, prediction_style, user_reason')
        .eq('match_id', body.matchId)
        .eq('user_id', auth.user.id)
        .maybeSingle(),
      supabase.from('matches_with_teams').select('*').eq('id', body.matchId).maybeSingle(),
    ]);
    const prediction = predictionResult.data;
    if (!prediction) return NextResponse.json({ error: 'Save your prediction first.' }, { status: 404 });
    if (!matchResult.data) return NextResponse.json({ error: 'Match not found.' }, { status: 404 });

    const text = await generateText(buildVerdictPrompt({
      match: matchResult.data as MatchWithTeams,
      predictedHomeScore: prediction.predicted_home_score,
      predictedAwayScore: prediction.predicted_away_score,
      predictionStyle: prediction.prediction_style as PredictionStyle,
      userReason: prediction.user_reason,
    }));

    const { error: saveError } = await supabase.from('predictions').update({ ai_verdict: text }).eq('id', prediction.id);
    if (saveError) console.error('saving ai_verdict failed', saveError.message);

    return NextResponse.json({ text });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Unknown error' }, { status: 500 });
  }
}
