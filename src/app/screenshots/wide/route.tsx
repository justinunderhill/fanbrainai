import { ImageResponse } from 'next/og';
import { connection } from 'next/server';
import { ogFonts } from '@/lib/og';
import { PromoCard } from '@/lib/og-promo';

// PWA install screenshot (wide / desktop form factor). Referenced from the web
// manifest's `screenshots` so Chrome/Android shows the richer, app-store-style
// install dialog instead of the minimal prompt. A branded promo card rendered
// with the same Node-runtime ImageResponse pattern as the OG routes — no binary
// asset to maintain, regenerates with the brand automatically.
// Matches the OG routes' proven setup: a Node-runtime, on-demand ImageResponse
// with cache headers. (force-static route handlers returning ImageResponse aren't
// reliably served by `next start`.) Fetched only at install time, so cheap.
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const SIZE = { width: 1280, height: 720 };

const CACHE_HEADERS = { 'Cache-Control': 'public, max-age=3600, s-maxage=86400, stale-while-revalidate=604800' };

export async function GET() {
  // See ../wide/route.tsx: opt out of prerender so `next start` serves it.
  await connection();
  return new ImageResponse(<PromoCard headline={120} />, { ...SIZE, fonts: await ogFonts(), headers: CACHE_HEADERS });
}
