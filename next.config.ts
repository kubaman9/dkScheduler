import type { NextConfig } from "next";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";

const nextConfig: NextConfig = {
  serverExternalPackages: ["mongoose", "bcryptjs"],
  eslint: { ignoreDuringBuilds: false },
  // This app lives in a subdirectory of a repo that has its own lockfile;
  // pin the trace root so Vercel bundles the right files.
  outputFileTracingRoot: dirname(fileURLToPath(import.meta.url)),
};

export default nextConfig;
