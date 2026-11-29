import { NextResponse } from 'next/server';
import { buildRoastPrompt } from '@/lib/ai/prompts';
import { generateText } from '@/lib/ai/openai';
import { createAdminClient } from '@/lib/supabase/admin';
import { createClient } from '@/lib/supabase/server';
import { rateLimit, tooManyRequestsResponse } from '@/lib/rate-limit';
import type { MatchWithTeams, PredictionStyle } from '@/lib/types';

/**
 * Roasts a pick. Fans can roast a scoreline before saving it, so the pick comes
 * from the request body; the roast is only stored when it matches the caller's
 * saved prediction for this match, so a stored roast always describes the pick
 * it sits on. Written server-side; the browser has no write access to ai_roast.
 */
export async function POST(request: Request) {
  try {
    const authClient = await createClient();
    const { data: auth } = await authClient.auth.getUser();
    if (!auth.user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const limit = rateLimit(`ai:roast:${auth.user.id}`, { limit: 15, windowMs: 60_000 });
    if (!limit.success) return tooManyRequestsResponse(limit.retryAfterSeconds);

    const body = await request.json() as {
      matchId: string;
      homeScore: number;
      awayScore: number;
      predictionStyle: PredictionStyle;
    };

    const supabase = createAdminClient();
    const { data: match, error } = await supabase.from('matches_with_teams').select('*').eq('id', body.matchId).single();
    if (error || !match) return NextResponse.json({ error: 'Match not found.' }, { status: 404 });

    const prompt = buildRoastPrompt({
      match: match as MatchWithTeams,
      predictedHomeScore: body.homeScore,
      predictedAwayScore: body.awayScore,
      predictionStyle: body.predictionStyle,
    });
    const text = await generateText(prompt);

    const { error: saveError } = await supabase
      .from('predictions')
      .update({ ai_roast: text })
      .eq('match_id', body.matchId)
      .eq('user_id', auth.user.id)
      .eq('predicted_home_score', body.homeScore)
      .eq('predicted_away_score', body.awayScore);
    if (saveError) console.error('saving ai_roast failed', saveError.message);

    return NextResponse.json({ text });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Unknown error' }, { status: 500 });
  }
}
