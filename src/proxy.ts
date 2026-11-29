import { NextResponse, type NextRequest } from 'next/server';
import { hasSupabasePublicEnv } from '@/lib/supabase/config';
import { updateSession } from '@/lib/supabase/middleware';

export async function proxy(request: NextRequest) {
  // The app renders a setup notice when Supabase is not configured; don't
  // attempt a session refresh (it would throw on missing env).
  if (!hasSupabasePublicEnv()) {
    return NextResponse.next({ request });
  }

  return updateSession(request);
}

export const config = {
  matcher: [
    /*
     * Match all request paths except ones that never read a user session:
     * - _next/static, _next/image (static files, image optimization)
     * - serwist (service worker script)
     * - api/admin (cron secret auth, not cookies)
     * - og image routes and PWA screenshots (public renders)
     * - favicon.ico, manifest, common static asset extensions
     * Signed-in API routes (api/ai, api/push) still run through here so their
     * session is refreshed before the handler reads it.
     */
    '/((?!_next/static|_next/image|serwist|api/admin|screenshots|favicon.ico|manifest.webmanifest|.*/og$|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico|avif)$).*)',
  ],
};
