import type { NextConfig } from "next";

const supabaseHost = process.env.SUPABASE_URL ? new URL(process.env.SUPABASE_URL).hostname : undefined;

const nextConfig: NextConfig = {
  // A self-contained server build that runs on any Node host or in Docker.
  output: "standalone",
  poweredByHeader: false,
  agentRules: false,
  reactStrictMode: true,
  images: {
    formats: ["image/avif", "image/webp"],
    remotePatterns: supabaseHost ? [{ protocol: "https", hostname: supabaseHost, pathname: "/storage/v1/object/public/**" }] : [],
  },
  experimental: {
    agentUpgrade: false,
    serverActions: { bodySizeLimit: "6mb" },
  },
};

export default nextConfig;
