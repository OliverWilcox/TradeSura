import path from "node:path";
import type { NextConfig } from "next";

// Build Review 30 Nov, fix 5 — TradeSura Admin on admin.tradesura.com. The
// admin is its own app (Muhammad's, on vercel.app); this project owns the
// domain and passes every request on that hostname straight through to it,
// so nothing changes on his side. ADMIN_UPSTREAM_URL is the admin app's own
// address; until it's set, ADMIN_APP_URL (the same address today) is used.
const ADMIN_HOST = "admin.tradesura.com";
const adminUpstream = (process.env.ADMIN_UPSTREAM_URL || process.env.ADMIN_APP_URL || "")
  .replace(/\s+/g, "")
  .replace(/\/$/, "");
const adminProxy = /^https:\/\//.test(adminUpstream) && !adminUpstream.includes(ADMIN_HOST) ? adminUpstream : null;
if (process.env.VERCEL) {
  console.log(`[admin proxy] ${ADMIN_HOST} -> ${adminProxy ? new URL(adminProxy).host : "off (no upstream set)"}`);
}

const nextConfig: NextConfig = {
  // Keep the dev overlay badge out of handover screenshots and demo recordings.
  devIndicators: false,
  // Quick tunnels (cloudflared) get a new random *.trycloudflare.com subdomain
  // each run; without this the dev server blocks hydration for that origin.
  allowedDevOrigins: ["*.trycloudflare.com"],
  // mobile/ has its own package-lock.json (separate Expo app, no workspaces);
  // without this Turbopack guesses at the workspace root from the two lockfiles.
  turbopack: {
    root: path.join(__dirname),
  },
  async rewrites() {
    if (!adminProxy) return [];
    return {
      // beforeFiles: on the admin hostname nothing of this app is served,
      // not even its /_next files — the admin app's own assets come through.
      beforeFiles: [
        { source: "/", has: [{ type: "host", value: ADMIN_HOST }], destination: `${adminProxy}/` },
        { source: "/:path*", has: [{ type: "host", value: ADMIN_HOST }], destination: `${adminProxy}/:path*` },
      ],
      afterFiles: [],
      fallback: [],
    };
  },
};

export default nextConfig;
