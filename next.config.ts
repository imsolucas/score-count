import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // In development the page only becomes interactive once the hot-reload socket
  // connects, and Next refuses that socket for hosts it was not started with.
  // Opening the dev server by IP (common from Windows into WSL, where
  // "localhost" may try IPv6 first and fail) would otherwise hang on "Loading…".
  allowedDevOrigins: ["127.0.0.1"],
  cacheComponents: true,
  partialPrefetching: true,
  // Loaded only for local development and tests; keep its WASM out of the bundle.
  serverExternalPackages: ["@electric-sql/pglite"],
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
