import type { NextConfig } from "next";

const isVercel = Boolean(process.env.VERCEL || process.env.VERCEL_ENV);

const nextConfig: NextConfig = {
  output: isVercel ? undefined : "export",
  images: {
    unoptimized: true,
  },
  experimental: {
    agentFeedback: true,
  },
  cacheComponents: isVercel,
  partialPrefetching: isVercel,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
