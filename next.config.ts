import type { NextConfig } from "next";
import {clientLicenseAudit} from './scripts/compliance/client-license-audit';

const nextConfig: NextConfig = {
  reactStrictMode: true,
  agentRules: false,
  // Refine and validate without overwriting a running demonstration build.
  distDir: process.env.VANDYGENOME_BUILD_DIR === 'production' ? '.next-production' : process.env.VANDYGENOME_BUILD_DIR === 'ui-dev' ? '.next-ui-dev' : process.env.VANDYGENOME_BUILD_DIR === 'ui-build' ? '.next-ui-build' : '.next',
  webpack(config, {isServer, dev}) {
    if (dev) config.watchOptions = { ...config.watchOptions, ignored: ['**/node_modules/**', '**/.git/**', '**/data/**', '**/.npm-cache/**', '**/.next*/**'] };
    if (!isServer && process.env.VANDYGENOME_LICENSE_AUDIT === '1') config.plugins.push(clientLicenseAudit());
    return config;
  },
  async headers() {
    return [{source:"/:path*",headers:[
      {key:"X-Robots-Tag",value:"noindex, nofollow, noarchive"},
      {key:"Referrer-Policy",value:"no-referrer"},
    ]}];
  },
};

export default nextConfig;
