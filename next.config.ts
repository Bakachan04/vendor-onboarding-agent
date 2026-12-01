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
  // Native or worker-thread packages run from node_modules, not the bundle: PGlite (local DB), tesseract.js
  // (spawns a worker script + WASM core), @napi-rs/canvas (native .node binary used to render scanned PDF pages).
  serverExternalPackages: ["@electric-sql/pglite", "tesseract.js", "tesseract.js-core", "@napi-rs/canvas", "nodemailer"],
  // Files read from disk at runtime, which tracing can't see through dynamic paths: the bundled English OCR model
  // (no external call, SPEC.md §11), tesseract's worker script and WASM core, and the committed fixtures ("Run a sample").
  outputFileTracingIncludes: {
    "/**": [
      "./node_modules/@tesseract.js-data/eng/4.0.0/**",
      "./node_modules/tesseract.js/src/**",
      "./node_modules/tesseract.js-core/**",
      // The worker script is spawned by path, so tracing can't see what it requires: list its dependencies.
      "./node_modules/{bmp-js,idb-keyval,is-url,node-fetch,whatwg-url,tr46,webidl-conversions,regenerator-runtime,wasm-feature-detect,zlibjs}/**",
      "./fixtures/**",
      // Read at runtime: the assumptions page renders SPEC.md §1; demo reset reseeds from rules/ and data/.
      "./SPEC.md",
      "./rules/**",
      "./data/**",
    ],
  },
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
