import type { Metadata } from 'next';
import Link from 'next/link';
import { Users } from 'lucide-react';
import { JoinLeagueButton } from '@/components/JoinLeagueButton';
import { SetupNotice } from '@/components/SetupNotice';
import { hasSupabasePublicEnv } from '@/lib/supabase/config';
import { createClient } from '@/lib/supabase/server';

export const metadata: Metadata = {
  title: 'Join a league · FanBrain AI',
  robots: { index: false },
};

type Preview = { id: string; name: string; member_count: number };

export default async function JoinLeaguePage({ params }: { params: Promise<{ code: string }> }) {
  if (!hasSupabasePublicEnv()) {
    return <SetupNotice />;
  }

  const { code } = await params;
  const supabase = await createClient();

  // Public-by-code preview so we can show the league name before the user joins.
  const { data } = await supabase.rpc('league_by_invite', { p_invite_code: code });
  const preview = (Array.isArray(data) ? data[0] : data) as Preview | undefined;

  if (!preview) {
    return (
      <div className="mx-auto max-w-lg rounded-3xl bg-pitch-800 p-6 text-center">
        <h1 className="font-display text-4xl font-extrabold uppercase leading-none">Invite not found</h1>
        <p className="mt-3 text-pitch-200">This invite link is invalid or the league no longer exists.</p>
        <Link href="/leagues" className="btn btn-primary mt-5 px-6 py-3">Go to leagues</Link>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-lg space-y-6">
      <section className="rounded-3xl bg-pitch-800 p-6 text-center sm:p-8">
        <div>
          <p className="mx-auto mb-3 inline-flex items-center gap-2 rounded-full bg-pitch-950 px-3 py-1.5 text-sm font-bold text-pitch-200">
            <Users size={16} aria-hidden="true" /> You&apos;re invited
          </p>
          <h1 className="break-words font-display text-5xl font-extrabold uppercase leading-none">{preview.name}</h1>
          <p className="mt-3 text-pitch-200">
            {preview.member_count} {preview.member_count === 1 ? 'member' : 'members'} already in. Join for weekly, season and all-time tables with
            your group, and see who beats the Brain.
          </p>
          <div className="mt-6 flex justify-center">
            <JoinLeagueButton inviteCode={code} />
          </div>
        </div>
      </section>
    </div>
  );
}
