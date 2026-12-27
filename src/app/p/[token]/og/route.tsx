import { ImageResponse } from 'next/og';
import { createAdminClient } from '@/lib/supabase/admin';
import { DISPLAY, OG, OG_CACHE, OG_SIZE, OgFrame, ogFonts } from '@/lib/og';
import { fanTypePhrase } from '@/lib/utils';

// Dynamic OG image as a Route Handler rather than the `opengraph-image` file convention:
// in this Next version the convention fails on dynamic routes ("failed to pipe response"
// on Node, empty body on edge). A route handler returns the ImageResponse as a normal
// Response on the Node runtime, where the admin client already works.
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const TRAITS = [
  { label: 'Logic', key: 'logic_score', color: OG.gold },
  { label: 'Chaos', key: 'chaos_score', color: OG.coral },
  { label: 'Loyalty', key: 'loyalty_score', color: OG.gold },
  { label: 'Risk', key: 'risk_score', color: OG.gold },
] as const;

export async function GET(_request: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const supabase = createAdminClient();
  const { data } = await supabase
    .from('fan_profiles')
    .select('personality_type, logic_score, chaos_score, loyalty_score, risk_score, user:users(display_name)')
    .eq('share_token', token)
    .maybeSingle();
  const profile = data as
    | {
        personality_type: string;
        logic_score: number;
        chaos_score: number;
        loyalty_score: number;
        risk_score: number;
        user: { display_name: string | null } | null;
      }
    | null;

  // Branded fallback when the token doesn't resolve, so the link still unfurls cleanly.
  const personalityType = profile?.personality_type ?? 'football fan';
  const displayName = profile?.user?.display_name?.trim() || 'A FanBrain fan';

  return new ImageResponse(
    (
      <OgFrame label="Fan personality" footer="What kind of fan are you?">
        <div style={{ display: 'flex', flexDirection: 'column' }}>
          <div style={{ display: 'flex', fontSize: '32px', color: OG.pitch200 }}>{`${displayName} is`}</div>
          <div
            style={{
              display: 'flex',
              fontFamily: DISPLAY,
              fontSize: '104px',
              fontWeight: 800,
              lineHeight: 0.95,
              marginTop: '8px',
              textTransform: 'uppercase',
              color: OG.gold,
            }}
          >
            {fanTypePhrase(personalityType)}
          </div>
        </div>

        <div style={{ display: 'flex', gap: '20px' }}>
          {TRAITS.map((trait) => {
            const value = (profile?.[trait.key] as number | undefined) ?? 0;
            return (
              <div
                key={trait.label}
                style={{ display: 'flex', flexDirection: 'column', flex: 1, gap: '12px', padding: '20px 22px', borderRadius: '24px', background: OG.pitch800 }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
                  <span style={{ fontSize: '24px', color: OG.pitch200 }}>{trait.label}</span>
                  <span style={{ fontFamily: DISPLAY, fontSize: '48px', fontWeight: 800, lineHeight: 1 }}>{String(value)}</span>
                </div>
                <div style={{ display: 'flex', width: '100%', height: '12px', background: OG.pitch950, borderRadius: '999px' }}>
                  <div style={{ width: `${Math.max(0, Math.min(100, value))}%`, height: '100%', background: trait.color, borderRadius: '999px' }} />
                </div>
              </div>
            );
          })}
        </div>
      </OgFrame>
    ),
    // Users can force a fresh card with a ?v= query param on the share URL.
    { ...OG_SIZE, fonts: await ogFonts(), headers: OG_CACHE },
  );
}
