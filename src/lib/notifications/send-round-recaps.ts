import type { SupabaseClient } from '@supabase/supabase-js';
import { ensureVapid, loadSubscriptionsByUser, sendToSubscriptions } from '@/lib/notifications/web-push';
import { buildRoundRecap, RECAP_PICK_SELECT, type RecapPick, type RoundRecap } from '@/lib/round-recap';
import { loadStreakRounds, PLAYED_ROUNDS_SELECT, roundStreak, type PlayedRow, type StreakRound } from '@/lib/round-streak';
import { roundNumberAt, roundWindow } from '@/lib/rounds';
import { SITE_URL } from '@/lib/site-url';
import { chunk, fetchAllPages } from '@/lib/supabase/queries';
import { brainLine, ordinal, type SixTableRow } from '@/lib/tables';

/** Sent on Mondays from 08:00 SAST. If the sync is down past midday, that week is skipped. */
const SEND_FROM_HOUR = 8;
const SEND_UNTIL_HOUR = 12;
const HOUR_MS = 3_600_000;

export type RoundMessage = { kind: 'recap' | 'comeback'; title: string; body: string; url: string };
type Summary = { usersNotified: number; deadSubscriptions: number };

export function inSendWindow(now: number): boolean {
  // Rounds start on Monday at 00:00 SAST.
  const sinceMonday = now - Date.parse(roundWindow(roundNumberAt(now)).startsAt);
  return sinceMonday >= SEND_FROM_HOUR * HOUR_MS && sinceMonday < SEND_UNTIL_HOUR * HOUR_MS;
}

function recapMessage(recap: RoundRecap): RoundMessage {
  const points = `${recap.points} ${recap.points === 1 ? 'point' : 'points'}`;
  const brain = recap.brainPoints === null ? '' : ` ${brainLine(recap.points, recap.brainPoints)}.`;
  return {
    kind: 'recap',
    title: `Your round ${recap.round} is in`,
    body: `${points}, ${ordinal(recap.rank)} out of ${recap.entrants}.${brain}`,
    url: `${SITE_URL}/`,
  };
}

/**
 * What to tell one player about the round that just finished: a recap if they
 * played it, or a comeback message if missing it is what ended their streak.
 * Someone who stays away gets that message once, not every Monday.
 */
export function roundMessage(recap: RoundRecap | null, rounds: StreakRound[], played: Set<number>, current: number): RoundMessage | null {
  if (recap) return recapMessage(recap);
  const comeback = roundStreak(rounds, played, current)?.comeback ?? null;
  const alreadyEnded = (roundStreak(rounds, played, current - 2)?.comeback ?? null) !== null;
  if (comeback === null || alreadyEnded) return null;
  return {
    kind: 'comeback',
    title: `Get your streak of ${comeback} back`,
    body: 'Make at least one Weekly Six pick this week and it picks up where it left off.',
    url: `${SITE_URL}/six`,
  };
}

/** Read-only: the message each player with alerts on would get for the round before `now`. */
export async function planRoundMessages(supabase: SupabaseClient, now: number): Promise<Map<string, RoundMessage>> {
  const plan = new Map<string, RoundMessage>();
  const current = roundNumberAt(now);
  const finished = current - 1;
  if (finished < 1) return plan;

  const subscribers = await fetchAllPages<{ user_id: string }>((from, to) =>
    supabase.from('push_subscriptions').select('user_id').order('id').range(from, to),
  );
  const userIds = [...new Set(subscribers.map((s) => s.user_id))];
  if (userIds.length === 0) return plan;

  // Read the table directly: the cached copy may predate the results this sync just settled.
  const [rounds, tableResult] = await Promise.all([
    loadStreakRounds(supabase, now),
    supabase.rpc('six_table', { p_from: finished, p_to: finished }),
  ]);
  if (tableResult.error) throw new Error(`six_table: ${tableResult.error.message}`);
  const table = (tableResult.data ?? []) as SixTableRow[];

  for (const ids of chunk(userIds)) {
    const [picks, playedRows] = await Promise.all([
      fetchAllPages<RecapPick & { user_id: string }>((from, to) =>
        supabase
          .from('predictions')
          .select(`user_id, ${RECAP_PICK_SELECT}`)
          .in('user_id', ids)
          .eq('match.round_matches.round.number', finished)
          .order('id')
          .range(from, to)
          .overrideTypes<(RecapPick & { user_id: string })[], { merge: false }>(),
      ),
      fetchAllPages<PlayedRow & { user_id: string }>((from, to) =>
        supabase
          .from('predictions')
          .select(`user_id, ${PLAYED_ROUNDS_SELECT}`)
          .in('user_id', ids)
          .order('id')
          .range(from, to)
          .overrideTypes<(PlayedRow & { user_id: string })[], { merge: false }>(),
      ),
    ]);
    for (const userId of ids) {
      const recap = buildRoundRecap(finished, table, picks.filter((p) => p.user_id === userId), userId);
      const played = new Set(
        playedRows.filter((p) => p.user_id === userId).flatMap((p) => p.match.round_matches.map((rm) => rm.round.number)),
      );
      const message = roundMessage(recap, rounds, played, current);
      if (message) plan.set(userId, message);
    }
  }
  return plan;
}

/**
 * Monday morning push about last week's Weekly Six. Each player is claimed in
 * `round_notifications` before anything is sent, so overlapping or repeated
 * syncs can't notify them twice. A failed delivery isn't retried.
 */
export async function sendRoundRecaps(supabase: SupabaseClient, now = Date.now()): Promise<Summary> {
  const summary: Summary = { usersNotified: 0, deadSubscriptions: 0 };
  if (!inSendWindow(now) || !ensureVapid()) return summary;

  const plan = await planRoundMessages(supabase, now);
  if (plan.size === 0) return summary;

  const { data: round, error: roundError } = await supabase
    .from('rounds')
    .select('id')
    .eq('number', roundNumberAt(now) - 1)
    .single();
  if (roundError) throw new Error(`rounds: ${roundError.message}`);

  // Conflicting rows are skipped and not returned, so this lists only the players this run claimed.
  const { data: claimed, error: claimError } = await supabase
    .from('round_notifications')
    .upsert(
      [...plan].map(([userId, message]) => ({ user_id: userId, round_id: round.id, kind: message.kind })),
      { onConflict: 'user_id,round_id', ignoreDuplicates: true },
    )
    .select('user_id');
  if (claimError) throw new Error(`round_notifications: ${claimError.message}`);

  const userIds = (claimed ?? []).map((c: { user_id: string }) => c.user_id);
  const subscriptions = await loadSubscriptionsByUser(supabase, userIds);
  for (const userId of userIds) {
    const { title, body, url } = plan.get(userId)!;
    const { delivered, dead } = await sendToSubscriptions(supabase, subscriptions.get(userId) ?? [], { title, body, url });
    if (delivered) summary.usersNotified += 1;
    summary.deadSubscriptions += dead;
  }
  return summary;
}
