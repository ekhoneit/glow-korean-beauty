// One id per build: after a redeploy an open tab sees the new id and reloads itself
// instead of asking for old JS files that no longer exist ("This page couldn't load").
const BUILD_ID = process.env.NEXT_DEPLOYMENT_ID || `b${Date.now().toString(36)}`;

/** @type {import('next').NextConfig} */
const nextConfig = {
  // the service worker must never be cached, or a new version would not reach phones
  async headers() {
    return [
      { source: "/sw.js", headers: [{ key: "Cache-Control", value: "no-cache, no-store, must-revalidate" }] },
    ];
  },
    output: "standalone",
    deploymentId: BUILD_ID,
    env: { NEXT_PUBLIC_BUILD_ID: BUILD_ID },
    images: {
        remotePatterns: [
            {
                protocol: "https",
                hostname: "**",
                pathname: "/**",
            },
        ],
    },
    webpack: (config) => {
        // unzipper (inside exceljs) has an optional S3 reader we never use
        config.resolve.alias = { ...config.resolve.alias, "@aws-sdk/client-s3": false };
        return config;
    },
};

export default nextConfig;
