import Link from 'next/link';
import { WifiOff } from 'lucide-react';

export const metadata = {
  title: 'Offline · FanBrain AI',
  description: 'FanBrain AI offline fallback page.',
};

export default function OfflinePage() {
  return (
    <section className="mx-auto max-w-xl rounded-3xl bg-pitch-800 p-6 text-center">
      <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-3xl bg-pitch-950 text-gold">
        <WifiOff size={30} aria-hidden="true" />
      </div>
      <h1 className="mt-5 font-display text-5xl font-extrabold uppercase leading-none">You&apos;re offline</h1>
      <p className="mx-auto mt-3 max-w-sm text-pitch-200">Reconnect to make picks, check the tables and get your AI verdicts.</p>
      <Link href="/" className="btn btn-primary mt-6 px-6 py-3">
        Try again
      </Link>
    </section>
  );
}
