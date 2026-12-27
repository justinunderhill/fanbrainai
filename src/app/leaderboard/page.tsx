import type { Metadata } from 'next';
import Link from 'next/link';
import { CollapsibleShare } from '@/components/CollapsibleShare';
import { CompetitionFilter } from '@/components/CompetitionFilter';
import { SetupNotice } from '@/components/SetupNotice';
import { StandingsView } from '@/components/StandingsView';
import { getCompetitions, getLeaderboard, getLiveCompetitionIds } from '@/lib/data/public';
import { getAuthUserId } from '@/lib/supabase/auth';
import { hasSupabasePublicEnv } from '@/lib/supabase/config';
import { createClient } from '@/lib/supabase/server';
import { fromLeaderboard } from '@/lib/tables';

const title = 'Leaderboard · FanBrain AI';
const description = 'These are the sharpest football fan brains. Can you out-predict them?';

export const metadata: Metadata = {
  title,
  description,
  alternates: { canonical: '/leaderboard' },
  openGraph: { title, description, url: '/leaderboard', images: [{ url: '/leaderboard/og', width: 1200, height: 630, alt: 'FanBrain leaderboard' }] },
  twitter: { card: 'summary_large_image', title, description, images: ['/leaderboard/og'] },
};

export default async function LeaderboardPage({
  searchParams,
}: {
  searchParams: Promise<{ competition?: string }>;
}) {
  if (!hasSupabasePublicEnv()) return <SetupNotice />;

  const { competition: selectedCode } = await searchParams;
  const supabase = await createClient();
  const [competitions, userId, liveIds] = await Promise.all([getCompetitions(), getAuthUserId(supabase), getLiveCompetitionIds()]);

  // Default (no selection) scopes to active competitions only, so a retired
  // tournament's points don't linger on the board; an explicit ?competition=
  // code (including an archived one) always wins.
  const selected = selectedCode ? competitions.find((c) => c.code === selectedCode) : undefined;
  // One cached, full-ordering fetch covers the list and "my" rank, which can sit outside the top 50.
  const standings = await getLeaderboard(selected?.id ?? null);
  const rows = fromLeaderboard(standings);
  const picks = standings.reduce((sum, row) => sum + row.total_predictions, 0);

  return (
    <div className="mx-auto max-w-xl">
      <p className="text-sm font-semibold text-pitch-300">
        All time · {standings.length} {standings.length === 1 ? 'fan' : 'fans'} · {picks} picks
      </p>
      <h1 className="mt-1 font-display text-5xl font-extrabold uppercase leading-none">Tables</h1>
      <StandingsView
        view="all"
        rows={rows}
        userId={userId}
        tabs={[
          { label: 'This round', href: '/tables', active: false },
          { label: 'Season', href: '/tables?view=season', active: false },
          { label: 'All time', href: '/leaderboard', active: true },
        ]}
        filters={
          competitions.length > 0 ? (
            <CompetitionFilter
              competitions={competitions}
              selectedCode={selectedCode ?? null}
              basePath="/leaderboard"
              allLabel="All active"
              liveCompetitionIds={new Set(liveIds)}
            />
          ) : undefined
        }
        empty={{ title: 'No points on the board yet.', body: 'The board fills in once the first predictions are scored.', cta: { label: 'Predict a match', href: '/matches' } }}
        footer={
          <div className="flex flex-col items-center gap-3">
            <p>
              Every pick counts here. Points are worked out by the scoring rules; the AI talks, it doesn&apos;t score.{' '}
              <Link href="/leagues" className="font-semibold text-gold underline-offset-2 hover:underline">
                Your private leagues
              </Link>
            </p>
            <CollapsibleShare
              buttonLabel="Share the board"
              path="/leaderboard"
              title="FanBrain leaderboard"
              heading="Share the board"
              blurb="Challenge your group chat to climb it."
              shareText="These are the sharpest football fan brains on FanBrain. Think you can beat them?"
            />
          </div>
        }
      />
    </div>
  );
}
