import { ImageResponse } from 'next/og';
import { getLeaderboard } from '@/lib/data/public';
import { DISPLAY, OG, OG_CACHE, OG_SIZE, OgFrame, ogFonts } from '@/lib/og';

// Dynamic OG image as a Route Handler (see /p/[token]/og for why the file convention
// is avoided in this Next version). Renders the public leaderboard podium so a shared
// /leaderboard link unfurls with the current top fans. No token — the board is public.
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  // Same default scope as /leaderboard: active competitions only, so a shared
  // link doesn't unfurl with a retired tournament's numbers baked in. One cached
  // read covers the podium and the whole-board footer stats.
  const allRows = await getLeaderboard(null);
  const podium = allRows.slice(0, 3);
  const fans = allRows.length;
  const picks = allRows.reduce((sum, r) => sum + (r.total_predictions ?? 0), 0);
  const exact = allRows.reduce((sum, r) => sum + (r.exact_scores ?? 0), 0);

  return new ImageResponse(
    (
      <OgFrame label="All-time table" footer={`${fans} fans · ${picks} picks · ${exact} exact scores`}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
          {podium.length > 0 ? (
            podium.map((row, i) => (
              <div
                key={row.user_id}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '28px',
                  padding: '14px 32px',
                  borderRadius: '28px',
                  background: i === 0 ? OG.gold : OG.pitch800,
                  color: i === 0 ? OG.ink : OG.chalk,
                }}
              >
                <div style={{ display: 'flex', width: '48px', fontFamily: DISPLAY, fontSize: '64px', fontWeight: 800, lineHeight: 1 }}>{String(i + 1)}</div>
                <div style={{ display: 'flex', flex: 1, fontSize: '42px', fontWeight: 700 }}>{row.display_name ?? 'Anonymous fan'}</div>
                <div style={{ display: 'flex', fontFamily: DISPLAY, fontSize: '64px', fontWeight: 800, lineHeight: 1 }}>{String(row.total_points)}</div>
              </div>
            ))
          ) : (
            <div style={{ display: 'flex', fontFamily: DISPLAY, fontSize: '96px', fontWeight: 800, textTransform: 'uppercase' }}>The table is wide open</div>
          )}
        </div>
      </OgFrame>
    ),
    { ...OG_SIZE, fonts: await ogFonts(), headers: OG_CACHE },
  );
}
