import { NextResponse } from 'next/server';
import { buildDebriefPrompt } from '@/lib/ai/prompts';
import { generateText } from '@/lib/ai/openai';
import { createAdminClient } from '@/lib/supabase/admin';
import { createClient } from '@/lib/supabase/server';
import { rateLimit, tooManyRequestsResponse } from '@/lib/rate-limit';
import type { MatchWithTeams } from '@/lib/types';

export async function POST(request: Request) {
  try {
    const authClient = await createClient();
    const { data: auth } = await authClient.auth.getUser();
    if (!auth.user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const limit = rateLimit(`ai:debrief:${auth.user.id}`, { limit: 6, windowMs: 60_000 });
    if (!limit.success) return tooManyRequestsResponse(limit.retryAfterSeconds);

    const body = await request.json() as { predictionId: string };
    const supabase = createAdminClient();

    const { data: prediction, error: predictionError } = await supabase.from('predictions').select('*').eq('id', body.predictionId).single();
    if (predictionError || !prediction) return NextResponse.json({ error: 'Prediction not found.' }, { status: 404 });
    if (prediction.user_id !== auth.user.id) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });

    const { data: match, error: matchError } = await supabase.from('matches_with_teams').select('*').eq('id', prediction.match_id).single();
    if (matchError || !match) return NextResponse.json({ error: 'Match not found.' }, { status: 404 });

    const typedMatch = match as MatchWithTeams;
    if (typedMatch.status !== 'final' || typedMatch.home_score == null || typedMatch.away_score == null) {
      return NextResponse.json({ error: 'Match is not final yet.' }, { status: 400 });
    }

    // Points are settled by the fixture sync (deterministic scoring, including
    // penalty-shootout advance picks). The AI route only reads them; it never
    // awards or rewrites points.
    const points = prediction.points_awarded as number;

    const text = await generateText(buildDebriefPrompt({
      match: typedMatch,
      predictedHomeScore: prediction.predicted_home_score,
      predictedAwayScore: prediction.predicted_away_score,
      points,
    }));

    await supabase.from('predictions').update({ ai_debrief: text }).eq('id', prediction.id);

    return NextResponse.json({ text, points });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Unknown error' }, { status: 500 });
  }
}
