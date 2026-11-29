import type { SupabaseClient } from '@supabase/supabase-js';

/**
 * Signed-in user's id for a Server Component, or null. Uses getClaims(), which
 * verifies the JWT locally when the project uses asymmetric signing keys (and
 * falls back to the Auth server otherwise), instead of getUser(), which always
 * makes a network round trip. Pages only need the id; API routes that write on
 * the user's behalf still call getUser().
 */
export async function getAuthUserId(supabase: SupabaseClient): Promise<string | null> {
  const { data, error } = await supabase.auth.getClaims();
  if (error || !data?.claims?.sub) return null;
  return data.claims.sub;
}
