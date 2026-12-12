import type { NextConfig } from "next";
import { assertPublicKey } from "./src/lib/config";

// GitHub Pages serves a project site under /<repo>, e.g. https://delyansl-123.github.io/step-up
const basePath = process.env.NEXT_PUBLIC_BASE_PATH ?? "";
assertPublicKey(process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? "");

const nextConfig: NextConfig = {
  // A static site: plain HTML/JS/CSS files that any static host (GitHub Pages) can serve.
  // Data, logins and files come from Supabase in the browser.
  output: "export",
  basePath: basePath || undefined,
  trailingSlash: true,
  poweredByHeader: false,
  reactStrictMode: true,
  images: { unoptimized: true },
};

export default nextConfig;
