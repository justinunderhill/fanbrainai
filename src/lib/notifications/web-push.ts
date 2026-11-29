import webpush from 'web-push';
import type { SupabaseClient } from '@supabase/supabase-js';

export type SubscriptionRow = {
  id: string;
  user_id: string;
  endpoint: string;
  p256dh: string;
  auth: string;
};

let vapidConfigured = false;

/** Lazily wire VAPID details from env; returns false if keys are missing. */
export function ensureVapid(): boolean {
  if (vapidConfigured) return true;
  const publicKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
  const privateKey = process.env.VAPID_PRIVATE_KEY;
  const subject = process.env.VAPID_SUBJECT || 'mailto:hello@fanbrainai.com';
  if (!publicKey || !privateKey) return false;
  webpush.setVapidDetails(subject, publicKey, privateKey);
  vapidConfigured = true;
  return true;
}

/** Every push subscription for the given users in one query, grouped by user. */
export async function loadSubscriptionsByUser(
  supabase: SupabaseClient,
  userIds: string[],
): Promise<Map<string, SubscriptionRow[]>> {
  const byUser = new Map<string, SubscriptionRow[]>();
  if (userIds.length === 0) return byUser;

  const { data, error } = await supabase
    .from('push_subscriptions')
    .select('id, user_id, endpoint, p256dh, auth')
    .in('user_id', userIds)
    .returns<SubscriptionRow[]>();
  if (error) throw new Error(`push_subscriptions: ${error.message}`);

  for (const row of data ?? []) {
    const list = byUser.get(row.user_id) ?? [];
    list.push(row);
    byUser.set(row.user_id, list);
  }
  return byUser;
}

/**
 * Sends one payload to each of a user's subscriptions. 404/410 mean the
 * subscription is gone for good, so it's pruned; other errors (network,
 * transient 5xx) are left for the next sync run. Returns whether at least one
 * delivery succeeded and how many dead subscriptions were removed.
 */
export async function sendToSubscriptions(
  supabase: SupabaseClient,
  subscriptions: SubscriptionRow[],
  payload: { title: string; body: string; url: string },
): Promise<{ delivered: boolean; dead: number }> {
  const body = JSON.stringify(payload);
  let delivered = false;
  let dead = 0;

  for (const subscription of subscriptions) {
    try {
      await webpush.sendNotification(
        { endpoint: subscription.endpoint, keys: { p256dh: subscription.p256dh, auth: subscription.auth } },
        body,
      );
      delivered = true;
    } catch (error) {
      const statusCode = (error as { statusCode?: number }).statusCode;
      if (statusCode === 404 || statusCode === 410) {
        await supabase.from('push_subscriptions').delete().eq('id', subscription.id);
        dead += 1;
      }
    }
  }

  return { delivered, dead };
}
