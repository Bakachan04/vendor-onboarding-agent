import type { NextConfig } from "next";
import { execSync } from "node:child_process";

// Every decision records the code version it ran under (DECISIONS #6). Vercel provides the commit SHA
// for Git deploys; CLI deploys and local builds fall back to the local git HEAD, else "uncommitted".
function codeSha() {
  if (process.env.VERCEL_GIT_COMMIT_SHA) return process.env.VERCEL_GIT_COMMIT_SHA;
  try {
    return execSync("git rev-parse HEAD", { stdio: ["ignore", "pipe", "ignore"] }).toString().trim();
  } catch {
    return "uncommitted";
  }
}

const nextConfig: NextConfig = {
  env: { CODE_SHA: codeSha() },
  serverExternalPackages: ["@electric-sql/pglite"],
  // Tailwind v4 runs as a Turbopack loader in this Next.js template (no PostCSS config).
  turbopack: {
    rules: {
      "*.css": { loaders: ["@tailwindcss/turbopack"], as: "*.css" },
    },
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Referrer-Policy", value: "same-origin" },
        ],
      },
    ];
  },
};

export default nextConfig;
