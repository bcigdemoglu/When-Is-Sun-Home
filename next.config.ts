import type { NextConfig } from "next";

const securityHeaders = [
  // The app is never meant to be embedded in another site.
  { key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  // Share links carry coordinates in the query string: never send it to other origins.
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "geolocation=(self), camera=(), microphone=()" },
];

const nextConfig: NextConfig = {
  reactCompiler: true,
  // Link previews: chat apps read Open Graph tags from <head> without running
  // scripts. Metadata here needs no I/O, so never stream it into <body>.
  htmlLimitedBots: /.*/,
  experimental: {
    // Turbopack's on-disk cache for `next build` is OFF on purpose. Vercel
    // restores `.next/cache` from the previous production deployment, and a
    // production build once shipped a stale stylesheet (old CSS with new
    // JavaScript) because of it. A cold build costs ~10 s; correctness wins.
    turbopackFileSystemCacheForBuild: false,
  },
  rewrites() {
    return Promise.resolve({
      // An agent that asks for markdown (Claude's fetcher does) gets the
      // report itself for any link to the app: same URL, same query string.
      // `via=accept` tells the route not to let shared caches keep it (the
      // URL is the app's too).
      beforeFiles: [
        {
          source: "/",
          has: [{ type: "header", key: "accept", value: "(?<accept>.*text/markdown.*)" }],
          destination: "/api/report.md?via=accept",
        },
      ],
    });
  },
  headers() {
    return Promise.resolve([{ source: "/:path*", headers: securityHeaders }]);
  },
};

export default nextConfig;
