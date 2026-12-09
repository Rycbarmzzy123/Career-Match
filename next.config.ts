import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  outputFileTracingIncludes:{'/api/jobs':['./config/licensed-feeds.json','./config/public-feed-policy.reviewed.json','./config/official-feed-assessments.json','./config/greenhouse-boards.json','./config/ats-boards.json'],'/api/health':['./config/licensed-feeds.json','./config/public-feed-policy.reviewed.json','./config/official-feed-assessments.json']},
  // A dedicated build directory permits local QA without overwriting a managed preview.
  distDir: process.env.CAREERMATCH_BUILD_DIR || ".next",
  async headers() {
    return [{ source: "/:path*", headers: [
      { key: "Content-Security-Policy", value: "default-src 'self'; script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'" + (process.env.NODE_ENV === "development" ? " 'unsafe-eval'" : "") + "; style-src 'self' 'unsafe-inline'; connect-src 'self'; img-src 'self' data:; font-src 'self'; frame-src 'none'; frame-ancestors 'none'; base-uri 'self'; form-action 'none'" },
      { key: "Referrer-Policy", value: "no-referrer" },
      { key: "X-Content-Type-Options", value: "nosniff" },
    ] }];
  },
  async redirects() {
    return [{ source: "/", destination: "/en/upload", permanent: false }];
  },
};

export default nextConfig;
