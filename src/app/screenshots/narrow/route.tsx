import { ImageResponse } from 'next/og';
import { connection } from 'next/server';
import { ogFonts } from '@/lib/og';
import { PromoCard } from '@/lib/og-promo';

// PWA install screenshot (narrow / mobile form factor). See ../wide/route.tsx.
// See ../wide/route.tsx — Node-runtime, on-demand ImageResponse with cache headers.
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const SIZE = { width: 720, height: 1280 };

const CACHE_HEADERS = { 'Cache-Control': 'public, max-age=3600, s-maxage=86400, stale-while-revalidate=604800' };

export async function GET() {
  // See ../wide/route.tsx: opt out of prerender so `next start` serves it.
  await connection();
  return new ImageResponse(<PromoCard headline={110} />, { ...SIZE, fonts: await ogFonts(), headers: CACHE_HEADERS });
}
