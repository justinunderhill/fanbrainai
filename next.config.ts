import type { NextConfig } from 'next';
import { withSerwist } from '@serwist/turbopack';

const nextConfig: NextConfig = {
  // The share-image routes read the display font from disk at request time
  // (src/lib/og.tsx), so make sure it ships with those functions.
  outputFileTracingIncludes: {
    '/r/[token]/og': ['./assets/fonts/**'],
    '/p/[token]/og': ['./assets/fonts/**'],
    '/leaderboard/og': ['./assets/fonts/**'],
    '/screenshots/*': ['./assets/fonts/**'],
  },
  images: {
    remotePatterns: [
      {
        protocol: 'https',
        hostname: 'flagcdn.com',
      },
      {
        protocol: 'https',
        hostname: 'crests.football-data.org',
      },
      {
        // API-Football team logos (South African Premiership)
        protocol: 'https',
        hostname: 'media.api-sports.io',
      },
    ],
  },
};

export default withSerwist(nextConfig);
