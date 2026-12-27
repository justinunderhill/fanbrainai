import Link from 'next/link';

export function SignInToPredictPanel({ returnTo }: { returnTo: string }) {
  return (
    <section className="animate-pop-in rounded-3xl bg-pitch-800 p-5">
      <h2 className="font-display text-3xl font-extrabold uppercase leading-none">Make your call</h2>
      <p className="mt-2 text-sm text-pitch-200">
        Join free to predict this match and get FanBrain&apos;s verdict on your pick.
      </p>
      <Link
        href={`/auth?mode=signup&next=${encodeURIComponent(returnTo)}`}
        className="btn btn-primary mt-4 px-6 py-3"
      >
        Join free to predict
      </Link>
      <Link
        href={`/auth?next=${encodeURIComponent(returnTo)}`}
        className="ml-4 mt-4 inline-flex min-h-11 items-center text-sm font-bold text-gold underline-offset-2 hover:underline"
      >
        I have an account
      </Link>
    </section>
  );
}
