import { ImageResponse } from 'next/og';
import { DISPLAY, OG, OG_SIZE, OgFrame, ogFonts } from '@/lib/og';

export const alt = 'FanBrain: call the scores, beat the Brain';
export const size = OG_SIZE;
export const contentType = 'image/png';

export default async function Image() {
  return new ImageResponse(
    (
      <OgFrame label="Football predictions" footer="Free to play. No betting.">
        <div style={{ display: 'flex', flexDirection: 'column' }}>
          <div style={{ display: 'flex', fontFamily: DISPLAY, fontSize: '132px', fontWeight: 800, lineHeight: 0.92, textTransform: 'uppercase' }}>
            Call the scores.
          </div>
          <div
            style={{ display: 'flex', fontFamily: DISPLAY, fontSize: '132px', fontWeight: 800, lineHeight: 0.92, textTransform: 'uppercase', color: OG.gold }}
          >
            Beat the Brain.
          </div>
          <div style={{ display: 'flex', fontSize: '32px', color: OG.pitch200, marginTop: '24px' }}>
            Six matches a week, tables with your mates, and an AI that reads your picks.
          </div>
        </div>
      </OgFrame>
    ),
    { ...size, fonts: await ogFonts() },
  );
}
