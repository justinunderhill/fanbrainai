import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { ReactNode } from 'react';

/** The app palette, as plain hex for ImageResponse (no Tailwind inside Satori). */
export const OG = {
  pitch950: '#0B2F22',
  pitch900: '#0E3B2B',
  pitch800: '#164A37',
  pitch700: '#1E5A43',
  pitch300: '#A8C5B5',
  pitch200: '#C9DDD2',
  gold: '#FFC93C',
  coral: '#FF6B5A',
  chalk: '#F4F1E8',
  ink: '#0B1F17',
} as const;

export const OG_SIZE = { width: 1200, height: 630 };

/** The only font passed to Satori, so every line on a card renders in it. */
export const DISPLAY = 'Barlow Condensed';

let fontData: Promise<Buffer> | null = null;

/**
 * Barlow Condensed ExtraBold (SIL OFL, see assets/fonts). Read once per server
 * instance; process.cwd() is the project root, and next.config traces the file
 * into the routes that render images.
 */
export async function ogFonts() {
  fontData ??= readFile(join(process.cwd(), 'assets/fonts/BarlowCondensed-ExtraBold.woff'));
  return [{ name: DISPLAY, data: await fontData, weight: 800 as const, style: 'normal' as const }];
}

/** Same cache policy for every share image: scrapers fetch reliably, changes show within the hour. */
export const OG_CACHE = { 'Cache-Control': 'public, max-age=300, s-maxage=3600, stale-while-revalidate=86400' };

/** Shared frame: wordmark and label on top, the card's content, then a footer line. */
export function OgFrame({ label, children, footer }: { label: string; children: ReactNode; footer?: ReactNode }) {
  return (
    <div
      style={{
        width: '100%',
        height: '100%',
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'space-between',
        padding: '64px 72px',
        background: OG.pitch900,
        color: OG.chalk,
        fontFamily: 'sans-serif',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: '18px' }}>
        <div style={{ display: 'flex', fontFamily: DISPLAY, fontSize: '44px', fontWeight: 800, textTransform: 'uppercase' }}>
          <span>Fan</span>
          <span style={{ color: OG.gold }}>Brain</span>
        </div>
        <div style={{ display: 'flex', fontSize: '26px', color: OG.pitch300 }}>{label}</div>
      </div>
      {children}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '26px', color: OG.pitch300 }}>
        {footer ?? <span />}
        <span>fanbrainai.com</span>
      </div>
    </div>
  );
}
