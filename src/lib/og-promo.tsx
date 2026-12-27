import { DISPLAY, OG, OgFrame } from '@/lib/og';

const FEATURES = ['Pick six matches a week', 'Tables with your mates', 'An AI that reads your picks'];

/** Install-dialog screenshot body, shared by the wide and narrow sizes. */
export function PromoCard({ headline }: { headline: number }) {
  return (
    <OgFrame label="Football predictions" footer="Free to play. No betting.">
      <div style={{ display: 'flex', flexDirection: 'column', gap: '36px' }}>
        <div style={{ display: 'flex', flexDirection: 'column' }}>
          <div style={{ display: 'flex', fontFamily: DISPLAY, fontSize: `${headline}px`, fontWeight: 800, lineHeight: 0.92, textTransform: 'uppercase' }}>
            Call the scores.
          </div>
          <div
            style={{ display: 'flex', fontFamily: DISPLAY, fontSize: `${headline}px`, fontWeight: 800, lineHeight: 0.92, textTransform: 'uppercase', color: OG.gold }}
          >
            Beat the Brain.
          </div>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
          {FEATURES.map((f) => (
            <div key={f} style={{ display: 'flex', alignItems: 'center', gap: '16px', fontSize: '34px', color: OG.pitch200 }}>
              <div style={{ display: 'flex', width: '14px', height: '14px', borderRadius: '999px', background: OG.gold }} />
              {f}
            </div>
          ))}
        </div>
      </div>
    </OgFrame>
  );
}
