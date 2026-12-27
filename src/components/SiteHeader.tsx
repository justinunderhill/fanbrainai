'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useState } from 'react';
import { BrainCircuit, Menu, X } from 'lucide-react';
import { AuthNavLink } from '@/components/AuthNavLink';

const NAV_LINKS = [
  { href: '/', label: 'Home' },
  { href: '/six', label: 'Weekly Six' },
  { href: '/matches', label: 'Matches' },
  { href: '/table', label: 'Log' },
  { href: '/predictions', label: 'My Picks' },
  { href: '/tables', label: 'Tables' },
  { href: '/leagues', label: 'Leagues' },
  { href: '/profile', label: 'Profile' },
];

export function SiteHeader() {
  const pathname = usePathname();
  const [menuOpen, setMenuOpen] = useState(false);

  // Close the mobile menu whenever the route changes (e.g. browser back/forward),
  // adjusting state during render per React's recommended pattern.
  const [lastPathname, setLastPathname] = useState(pathname);
  if (pathname !== lastPathname) {
    setLastPathname(pathname);
    setMenuOpen(false);
  }

  return (
    <header className="pt-safe sticky top-0 z-30 bg-pitch-950">
      <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-3 sm:py-4">
        <Link
          href="/"
          onClick={() => setMenuOpen(false)}
          className="group flex min-h-11 items-center gap-2"
          aria-label="FanBrain AI home"
        >
          <span className="rounded-xl bg-gold p-1.5 text-ink transition-transform duration-200 group-hover:rotate-6 group-active:scale-95">
            <BrainCircuit size={20} aria-hidden="true" />
          </span>
          <span className="font-display text-2xl font-extrabold uppercase leading-none tracking-wide text-chalk">
            Fan<span className="text-gold">Brain</span>
          </span>
        </Link>

        {/* Desktop nav */}
        <nav className="hidden items-center gap-4 text-sm font-semibold text-pitch-200 md:flex">
          {NAV_LINKS.map((link) => {
            const active = link.href === '/' ? pathname === '/' : pathname === link.href || pathname.startsWith(`${link.href}/`) || (link.href === '/tables' && pathname === '/leaderboard');
            return (
              <Link
                key={link.href}
                href={link.href}
                aria-current={active ? 'page' : undefined}
                className={`nav-link ${active ? 'text-gold' : ''}`}
              >
                {link.label}
              </Link>
            );
          })}
          <AuthNavLink />
        </nav>

        {/* Mobile menu toggle */}
        <button
          type="button"
          onClick={() => setMenuOpen((open) => !open)}
          aria-expanded={menuOpen}
          aria-controls="mobile-nav"
          aria-label={menuOpen ? 'Close menu' : 'Open menu'}
          className="btn btn-ghost p-2 md:hidden"
        >
          {menuOpen ? <X size={20} /> : <Menu size={20} />}
        </button>
      </div>

      {/* Mobile nav dropdown */}
      {menuOpen && (
        <nav
          id="mobile-nav"
          className="bg-pitch-950 px-4 pb-4 pt-1 md:hidden"
        >
          <div className="mx-auto flex max-w-6xl flex-col gap-1">
            {NAV_LINKS.map((link) => {
              const active = pathname === link.href;
              return (
                <Link
                  key={link.href}
                  href={link.href}
                  onClick={() => setMenuOpen(false)}
                  aria-current={active ? 'page' : undefined}
                  className={`rounded-xl px-3 py-3 text-base font-bold transition-colors ${
                    active ? 'bg-pitch-800 text-gold' : 'text-pitch-200 hover:bg-pitch-900 hover:text-chalk'
                  }`}
                >
                  {link.label}
                </Link>
              );
            })}
            <AuthNavLink className="mt-2 w-full" onNavigate={() => setMenuOpen(false)} />
          </div>
        </nav>
      )}
    </header>
  );
}
