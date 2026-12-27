import type { NextConfig } from 'next';
import { withSerwist } from '@serwist/turbopack';

const nextConfig: NextConfig = {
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
