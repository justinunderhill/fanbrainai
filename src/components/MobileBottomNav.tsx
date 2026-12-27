'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { BrainCircuit, Home, ListChecks, Medal, Target, Trophy } from 'lucide-react';

const ITEMS = [
  { href: '/', label: 'Home', icon: Home },
  { href: '/six', label: 'Six', icon: Target },
  { href: '/matches', label: 'Matches', icon: Trophy },
  { href: '/predictions', label: 'Picks', icon: ListChecks },
  { href: '/tables', label: 'Tables', icon: Medal },
  { href: '/profile', label: 'Profile', icon: BrainCircuit },
];

export function MobileBottomNav() {
  const pathname = usePathname();

  return (
    <nav className="fixed inset-x-0 bottom-0 z-40 bg-pitch-950 px-3 pb-mobile-nav-safe pt-2 md:hidden" aria-label="Primary">
      <div className="mx-auto grid max-w-md grid-cols-6 gap-1">
        {ITEMS.map((item) => {
          // Home only lights up on the exact root; every other tab also matches its
          // sub-routes (e.g. /matches/123). Without the special-case, "/" startsWith
          // would mark Home active on every page.
          const active =
            item.href === '/' ? pathname === '/' : pathname === item.href || pathname.startsWith(`${item.href}/`) || (item.href === '/tables' && pathname === '/leaderboard');
          const Icon = item.icon;
          return (
            <Link
              key={item.href}
              href={item.href}
              aria-current={active ? 'page' : undefined}
              className={`flex min-h-14 flex-col items-center justify-center gap-1 rounded-2xl px-1 text-xs font-bold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-gold ${
                active ? 'bg-gold text-ink' : 'text-pitch-300 hover:bg-pitch-900 hover:text-chalk'
              }`}
            >
              <Icon size={19} aria-hidden="true" />
              <span className="truncate">{item.label}</span>
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
