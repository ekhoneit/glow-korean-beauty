/** @type {import('next').NextConfig} */
const nextConfig = {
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
