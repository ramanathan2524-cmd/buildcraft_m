import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  reactStrictMode: true,
  // The design-tokens package ships TypeScript source; let Next transpile it.
  transpilePackages: ['@buildcraft/design-tokens'],
};

export default nextConfig;
