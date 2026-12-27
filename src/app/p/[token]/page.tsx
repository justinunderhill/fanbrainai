import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { cache } from 'react';
import { ShieldCheck } from 'lucide-react';
import { FanProfileTraits } from '@/components/FanProfileTraits';
import { createAdminClient } from '@/lib/supabase/admin';
import { fanTypePhrase } from '@/lib/utils';

type SharedProfile = {
  personality_type: string;
  logic_score: number;
  chaos_score: number;
  loyalty_score: number;
  risk_score: number;
  summary: string;
};

// Public, unlisted page. The token is an unguessable UUID read via the service-role
// admin client, so owner-only RLS is untouched. Only the fields below are ever exposed —
// never predictions, email, or user_id (beyond the internal display-name lookup).
// Wrapped in cache() so generateMetadata and the page share one lookup per request;
// the display name comes along as an embed instead of a second query.
const getSharedProfile = cache(async (token: string): Promise<{ profile: SharedProfile; displayName: string } | null> => {
  const supabase = createAdminClient();
  const { data } = await supabase
    .from('fan_profiles')
    .select('personality_type, logic_score, chaos_score, loyalty_score, risk_score, summary, user:users(display_name)')
    .eq('share_token', token)
    .maybeSingle();

  const row = data as (SharedProfile & { user: { display_name: string | null } | null }) | null;
  if (!row) return null;

  const { user, ...profile } = row;
  return { profile, displayName: user?.display_name?.trim() || 'A FanBrain fan' };
});

export async function generateMetadata({ params }: { params: Promise<{ token: string }> }): Promise<Metadata> {
  const { token } = await params;
  const result = await getSharedProfile(token);

  if (!result) {
    return { title: 'Profile not found · FanBrain AI' };
  }

  const title = `${result.displayName} is ${fanTypePhrase(result.profile.personality_type)} · FanBrain`;
  const description = result.profile.summary;
  const image = { url: `/p/${token}/og`, width: 1200, height: 630, alt: 'FanBrain fan personality' };
  // Relative URLs resolve against metadataBase (NEXT_PUBLIC_SITE_URL) into absolute links.
  const path = `/p/${token}`;

  return {
    title,
    description,
    alternates: { canonical: path },
    openGraph: {
      title,
      description,
      type: 'profile',
      url: path,
      images: [image],
    },
    twitter: {
      card: 'summary_large_image',
      title,
      description,
      images: [image],
    },
  };
}

export default async function SharedProfilePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const result = await getSharedProfile(token);

  if (!result) notFound();

  const { profile, displayName } = result;

  return (
    <div className="mx-auto flex max-w-xl flex-col gap-4">
      <div>
        <p className="text-sm font-semibold text-pitch-300">Fan personality</p>
        <h1 className="mt-1 break-words font-display text-5xl font-extrabold uppercase leading-none">{displayName}</h1>
      </div>

      <section className="rounded-3xl bg-pitch-800 p-5">
        <div className="flex items-start justify-between gap-4">
          <div>
            <p className="text-xs font-extrabold uppercase tracking-wide text-gold">AI fan type</p>
            <h2 className="mt-1 font-display text-4xl font-extrabold uppercase leading-none">{profile.personality_type}</h2>
          </div>
          <span className="rounded-2xl bg-pitch-700 p-3 text-gold">
            <ShieldCheck size={26} aria-hidden="true" />
          </span>
        </div>
        <p className="mt-3 text-chalk">{profile.summary}</p>
        <p className="mt-3 text-xs text-pitch-300">Built from how they predict, not who they are.</p>
      </section>

      <FanProfileTraits scores={profile} />

      <section className="rounded-3xl bg-pitch-800 p-6 text-center">
        <h2 className="font-display text-3xl font-extrabold uppercase leading-none">What kind of fan are you?</h2>
        <p className="mx-auto mt-2 max-w-sm text-pitch-200">Make five predictions and FanBrain reads your fan type from how you call games. Free, no betting.</p>
        <div className="mt-5 flex flex-col items-center gap-2">
          <Link href="/auth?mode=signup&next=/six" className="btn btn-primary px-6 py-3">
            Join free
          </Link>
          <Link href="/" className="inline-flex min-h-11 items-center text-sm font-bold text-pitch-200 hover:text-chalk">
            Have a look first
          </Link>
        </div>
      </section>
    </div>
  );
}
