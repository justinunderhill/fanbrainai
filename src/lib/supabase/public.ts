import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { getSupabasePublicEnv } from '@/lib/supabase/config';

let publicClient: SupabaseClient | undefined;

/**
 * Cookie-free anon client for public data (fixtures, teams, competitions,
 * standings, leaderboard). It carries no user session, so its results are the
 * same for every visitor and safe to cache across requests. Never use it for
 * anything RLS scopes to a user.
 */
export function createPublicClient(): SupabaseClient {
  if (!publicClient) {
    const { url, anonKey } = getSupabasePublicEnv();
    publicClient = createClient(url, anonKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
  }
  return publicClient;
}
