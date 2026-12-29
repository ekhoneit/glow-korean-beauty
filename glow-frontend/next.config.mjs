// One id per build: after a redeploy an open tab sees the new id and reloads itself
// instead of asking for old JS files that no longer exist ("This page couldn't load").
// Only where the config is fixed at build time (standalone server.js); `next start` would read it again.
const BUILD_ID = process.env.NEXT_DEPLOYMENT_ID || (process.env.NEXT_STANDALONE === "1" ? `b${Date.now().toString(36)}` : undefined);

/** @type {import('next').NextConfig} */
const nextConfig = {
  // the service worker must never be cached, or a new version would not reach phones
  async headers() {
    return [
      { source: "/sw.js", headers: [{ key: "Cache-Control", value: "no-cache, no-store, must-revalidate" }] },
    ];
  },
  ...(BUILD_ID && { deploymentId: BUILD_ID }),
  // Docker builds set NEXT_STANDALONE=1: a self-contained server (~50MB) instead of all node_modules.
  // Nixpacks builds are unaffected.
  ...(process.env.NEXT_STANDALONE === "1" && { output: "standalone" }),
  images: {
    remotePatterns: [
      {
        protocol: "https",
        hostname: "**",
      },
      {
        protocol: "http",
        hostname: "**",
      },
    ],
  },
};

export default nextConfig;
