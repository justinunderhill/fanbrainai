import type { SupabaseClient } from '@supabase/supabase-js';
import { ensureVapid, loadSubscriptionsByUser, sendToSubscriptions } from '@/lib/notifications/web-push';
import { chunk, fetchAllPages } from '@/lib/supabase/queries';
import { SITE_URL } from '@/lib/site-url';

type EmbeddedTeam = { name: string; emoji_flag: string | null };

type PredictionRow = {
  id: string;
  user_id: string;
  match_id: string;
  points_awarded: number;
  share_token: string;
  match: {
    home_score: number;
    away_score: number;
    home_team: EmbeddedTeam;
    away_team: EmbeddedTeam;
  };
};

type Summary = { usersNotified: number; predictionsMarked: number; deadSubscriptions: number };

function pointsPhrase(points: number): string {
  if (points >= 5) return 'you nailed the exact score, +5 pts!';
  if (points === 4) return 'right result and margin, +4 pts!';
  if (points === 3) return 'you called the result, +3 pts!';
  if (points === 1) return 'one score right, +1 pt.';
  return 'no points this time — better luck next match.';
}

/**
 * Sends one personal "your result is in" push per user for predictions that just
 * went final, then marks them so reruns never re-notify. Batches multiple settled
 * picks from the same sync run into a single digest. Safe to call repeatedly: the
 * `result_notified_at` guard makes it idempotent. Delivery problems are swallowed
 * per subscription so a notification failure can't break the result sync.
 */
export async function sendResultNotifications(supabase: SupabaseClient): Promise<Summary> {
  const summary: Summary = { usersNotified: 0, predictionsMarked: 0, deadSubscriptions: 0 };

  if (!ensureVapid()) return summary;

  // Unnotified predictions on final matches with a known score, joined to the
  // match for the message body. Filtering through the join keeps this to the
  // (normally tiny) backlog instead of listing every final match id.
  const predictions = await fetchAllPages<PredictionRow>((from, to) =>
    supabase
      .from('predictions')
      .select(
        'id, user_id, match_id, points_awarded, share_token, ' +
          'match:matches!inner(home_score, away_score, ' +
          'home_team:teams!matches_home_team_id_fkey(name, emoji_flag), ' +
          'away_team:teams!matches_away_team_id_fkey(name, emoji_flag))',
      )
      .is('result_notified_at', null)
      .eq('match.status', 'final')
      .not('match.home_score', 'is', null)
      .not('match.away_score', 'is', null)
      .order('id')
      .range(from, to)
      .overrideTypes<PredictionRow[], { merge: false }>(),
  );

  if (!predictions.length) return summary;

  // Group unnotified predictions by user for one digest each.
  const byUser = new Map<string, PredictionRow[]>();
  for (const prediction of predictions) {
    const list = byUser.get(prediction.user_id) ?? [];
    list.push(prediction);
    byUser.set(prediction.user_id, list);
  }

  const subscriptionsByUser = await loadSubscriptionsByUser(supabase, [...byUser.keys()]);
  const notifiedPredictionIds: string[] = [];

  for (const [userId, userPredictions] of byUser) {
    const subscriptions = subscriptionsByUser.get(userId) ?? [];

    // Even with no live subscription, mark these as notified so we never accrue
    // a stale backlog that fires the moment the user later subscribes.
    if (subscriptions.length) {
      const { delivered, dead } = await sendToSubscriptions(supabase, subscriptions, buildMessage(userPredictions));
      if (delivered) summary.usersNotified += 1;
      summary.deadSubscriptions += dead;
    }
    // Mark regardless of per-endpoint failures: with batched 30-min digests,
    // re-sending the same settled results later would be worse than dropping one.
    notifiedPredictionIds.push(...userPredictions.map((p) => p.id));
  }

  const notifiedAt = new Date().toISOString();
  for (const batch of chunk(notifiedPredictionIds)) {
    await supabase.from('predictions').update({ result_notified_at: notifiedAt }).in('id', batch);
  }
  summary.predictionsMarked = notifiedPredictionIds.length;

  return summary;
}

function buildMessage(predictions: PredictionRow[]): { title: string; body: string; url: string } {
  if (predictions.length === 1) {
    const prediction = predictions[0];
    const { match } = prediction;
    const flag = match.home_team.emoji_flag ? `${match.home_team.emoji_flag} ` : '';
    return {
      title: 'Your result is in ⚽',
      body: `${flag}${match.home_team.name} ${match.home_score}–${match.away_score} ${match.away_team.name} — ${pointsPhrase(prediction.points_awarded)}`,
      url: `${SITE_URL}/r/${prediction.share_token}`,
    };
  }

  const totalPoints = predictions.reduce((sum, p) => sum + p.points_awarded, 0);
  return {
    title: 'Your results are in ⚽',
    body: `${predictions.length} of your matches just scored, +${totalPoints} pts total. Tap to see how you did.`,
    url: `${SITE_URL}/predictions`,
  };
}
