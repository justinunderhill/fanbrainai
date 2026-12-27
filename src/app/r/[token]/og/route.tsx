import { ImageResponse } from 'next/og';
import { createAdminClient } from '@/lib/supabase/admin';
import { pointsBadge } from '@/lib/scoring';
import { DISPLAY, OG, OG_CACHE, OG_SIZE, OgFrame, ogFonts } from '@/lib/og';
import { MATCH_WITH_TEAMS_SELECT } from '@/lib/supabase/queries';
import type { MatchWithTeams } from '@/lib/types';

// Dynamic OG image as a Route Handler rather than the `opengraph-image` file convention:
// in this Next version the convention fails on dynamic routes ("failed to pipe response"
// on Node, empty body on edge). A route handler returns the ImageResponse as a normal
// Response on the Node runtime, where the admin client already works. Mirrors /p/[token]/og.
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(_request: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const supabase = createAdminClient();
  // One query: the pick with its match and the fan's display name embedded.
  const { data } = await supabase
    .from('predictions')
    .select(
      `predicted_home_score, predicted_away_score, points_awarded, match:matches(${MATCH_WITH_TEAMS_SELECT}), user:users(display_name)`,
    )
    .eq('share_token', token)
    .maybeSingle();
  const prediction = data as
    | {
        predicted_home_score: number;
        predicted_away_score: number;
        points_awarded: number;
        match: MatchWithTeams | null;
        user: { display_name: string | null } | null;
      }
    | null;
  const match = prediction?.match ?? null;
  const displayName = prediction?.user?.display_name?.trim() || 'A FanBrain fan';

  // Branded fallback when the token doesn't resolve (or the match isn't final yet),
  // so the link still unfurls cleanly.
  const settled = Boolean(prediction && match && match.status === 'final');
  const homeName = match?.home_team.name ?? 'Football';
  const awayName = match?.away_team.name ?? 'predictions';
  const badge = settled ? pointsBadge(prediction!.points_awarded) : null;
  const badgeStyle =
    badge?.tone === 'exact'
      ? { background: OG.gold, color: OG.ink }
      : badge?.tone === 'result'
        ? { background: OG.pitch300, color: OG.ink }
        : { background: OG.pitch700, color: OG.chalk };

  const scoreLine = (name: string, score: number | null) => (
    <div style={{ display: 'flex', alignItems: 'center', gap: '28px' }}>
      <div style={{ display: 'flex', flex: 1, fontSize: '46px', fontWeight: 700 }}>{name}</div>
      <div style={{ display: 'flex', fontFamily: DISPLAY, fontSize: '96px', fontWeight: 800, lineHeight: 1 }}>{String(score ?? 0)}</div>
    </div>
  );

  return new ImageResponse(
    (
      <OgFrame label="Prediction result" footer={settled ? 'Think you can call it better?' : 'Free football predictions. No betting.'}>
        {settled ? (
          <div style={{ display: 'flex', gap: '40px', alignItems: 'center' }}>
            <div style={{ display: 'flex', flexDirection: 'column', flex: 1, gap: '8px' }}>
              <div style={{ display: 'flex', fontSize: '24px', color: OG.pitch300, textTransform: 'uppercase', letterSpacing: '0.06em' }}>
                Full time
              </div>
              {scoreLine(homeName, match!.home_score)}
              {scoreLine(awayName, match!.away_score)}
            </div>
            <div
              style={{
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                gap: '14px',
                width: '330px',
                padding: '30px 24px',
                borderRadius: '32px',
                background: OG.pitch950,
              }}
            >
              <div style={{ display: 'flex', fontSize: '24px', color: OG.pitch300, textAlign: 'center' }}>{`${displayName} called`}</div>
              <div style={{ display: 'flex', fontFamily: DISPLAY, fontSize: '110px', fontWeight: 800, lineHeight: 1, color: OG.gold }}>
                {`${prediction!.predicted_home_score}-${prediction!.predicted_away_score}`}
              </div>
              {badge && (
                <div style={{ display: 'flex', fontSize: '24px', fontWeight: 700, padding: '10px 22px', borderRadius: '999px', ...badgeStyle }}>
                  {badge.label}
                </div>
              )}
            </div>
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column' }}>
            <div style={{ display: 'flex', fontFamily: DISPLAY, fontSize: '110px', fontWeight: 800, lineHeight: 0.95, textTransform: 'uppercase' }}>
              Call the scores.
            </div>
            <div style={{ display: 'flex', fontFamily: DISPLAY, fontSize: '110px', fontWeight: 800, lineHeight: 0.95, textTransform: 'uppercase', color: OG.gold }}>
              Beat the Brain.
            </div>
          </div>
        )}
      </OgFrame>
    ),
    { ...OG_SIZE, fonts: await ogFonts(), headers: OG_CACHE },
  );
}
