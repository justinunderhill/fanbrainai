import type { SupabaseClient } from '@supabase/supabase-js';
import { ensureVapid, loadSubscriptionsByUser, sendToSubscriptions } from '@/lib/notifications/web-push';
import { SITE_URL } from '@/lib/site-url';

/** How far ahead of kickoff we nudge users who haven't predicted yet. */
const REMINDER_WINDOW_HOURS = 6;

type UpcomingMatchRow = {
  id: string;
  kickoff_time: string;
  home_team: { name: string; emoji_flag: string | null };
  away_team: { name: string; emoji_flag: string | null };
};

type Summary = { usersNotified: number; remindersMarked: number; deadSubscriptions: number };

/**
 * Sends one batched "get your picks in" push per opted-in user who still hasn't
 * predicted a match kicking off within the next REMINDER_WINDOW_HOURS. Records
 * each (user, match) nudge in `prediction_reminders` so re-runs of the 30-min
 * sync never re-ping for the same match. Only users with a live push
 * subscription are eligible. Delivery problems are swallowed per subscription so a
 * notification failure can't break the result sync that calls this.
 */
export async function sendPredictionReminders(supabase: SupabaseClient): Promise<Summary> {
  const summary: Summary = { usersNotified: 0, remindersMarked: 0, deadSubscriptions: 0 };

  if (!ensureVapid()) return summary;

  // Scheduled matches kicking off inside the reminder window (future-only).
  const now = Date.now();
  const windowEnd = new Date(now + REMINDER_WINDOW_HOURS * 60 * 60 * 1000).toISOString();
  const { data: upcoming } = await supabase
    .from('matches_with_teams')
    .select('id, kickoff_time, home_team, away_team')
    .eq('status', 'scheduled')
    .gt('kickoff_time', new Date(now).toISOString())
    .lte('kickoff_time', windowEnd)
    .order('kickoff_time', { ascending: true })
    .returns<UpcomingMatchRow[]>();

  if (!upcoming?.length) return summary;

  const matchById = new Map(upcoming.map((m) => [m.id, m]));
  const windowMatchIds = Array.from(matchById.keys());

  // Eligible users = those with at least one push subscription. No point nudging
  // someone who can't receive a push. One query loads every subscription.
  const { data: subRows } = await supabase
    .from('push_subscriptions')
    .select('user_id')
    .returns<{ user_id: string }[]>();

  const eligibleUserIds = Array.from(new Set((subRows ?? []).map((r) => r.user_id)));
  if (!eligibleUserIds.length) return summary;
  const subscriptionsByUser = await loadSubscriptionsByUser(supabase, eligibleUserIds);

  // Predictions and prior reminders already covering these window matches, so we
  // only nudge about matches a user has neither predicted nor been reminded of.
  const { data: predictedRows } = await supabase
    .from('predictions')
    .select('user_id, match_id')
    .in('user_id', eligibleUserIds)
    .in('match_id', windowMatchIds)
    .returns<{ user_id: string; match_id: string }[]>();

  const { data: remindedRows } = await supabase
    .from('prediction_reminders')
    .select('user_id, match_id')
    .in('user_id', eligibleUserIds)
    .in('match_id', windowMatchIds)
    .returns<{ user_id: string; match_id: string }[]>();

  const coveredByUser = new Map<string, Set<string>>();
  for (const row of [...(predictedRows ?? []), ...(remindedRows ?? [])]) {
    const set = coveredByUser.get(row.user_id) ?? new Set<string>();
    set.add(row.match_id);
    coveredByUser.set(row.user_id, set);
  }

  const markedReminders: { user_id: string; match_id: string }[] = [];

  for (const userId of eligibleUserIds) {
    const covered = coveredByUser.get(userId) ?? new Set<string>();
    const missing = windowMatchIds.filter((id) => !covered.has(id));
    if (!missing.length) continue;

    const subscriptions = subscriptionsByUser.get(userId) ?? [];
    if (subscriptions.length) {
      const { delivered, dead } = await sendToSubscriptions(supabase, subscriptions, buildMessage(missing, matchById));
      if (delivered) summary.usersNotified += 1;
      summary.deadSubscriptions += dead;
    }
    // Mark regardless of per-endpoint failures: re-nudging on the next 30-min run
    // would be more annoying than dropping a single reminder.
    markedReminders.push(...missing.map((matchId) => ({ user_id: userId, match_id: matchId })));
  }

  if (markedReminders.length) {
    // ignoreDuplicates so a race with a concurrent run can't error on the pkey.
    await supabase
      .from('prediction_reminders')
      .upsert(markedReminders, { onConflict: 'user_id,match_id', ignoreDuplicates: true });
    summary.remindersMarked = markedReminders.length;
  }

  return summary;
}

function buildMessage(
  missingMatchIds: string[],
  matchById: Map<string, UpcomingMatchRow>,
): { title: string; body: string; url: string } {
  if (missingMatchIds.length === 1) {
    const match = matchById.get(missingMatchIds[0])!;
    const flag = match.home_team.emoji_flag ? `${match.home_team.emoji_flag} ` : '';
    return {
      title: '⏰ Kickoff coming up',
      body: `${flag}${match.home_team.name} vs ${match.away_team.name} kicks off soon — get your pick in before it locks.`,
      url: `${SITE_URL}/matches/${missingMatchIds[0]}`,
    };
  }

  return {
    title: '⏰ Matches kicking off soon',
    body: `${missingMatchIds.length} matches kick off in the next few hours and you haven't called them yet. Lock in your picks!`,
    url: `${SITE_URL}/matches`,
  };
}
