import { SignJWT, jwtVerify } from "jose";

// The homeowner website (TradeSura_Web, a separate Next.js app) signs a
// short-lived token for each call it makes to /api/web/v1. Server to server
// only; no browser ever sees one. HS256 with WEB_API_SECRET, which must differ
// from SESSION_SECRET and ADMIN_API_SECRET so an app token or an admin token
// can never pass as a website token, or the other way round. Issuer and
// audience are pinned for the same reason. Same design as lib/admin-api/token.ts.

export const WEB_TOKEN_ISSUER = "tradesura-web";
export const WEB_TOKEN_AUDIENCE = "tradesura-api:web";
/** Longest a token may live (exp − iat). The website signs per request. */
export const WEB_TOKEN_MAX_SECONDS = 120;

export type WebTokenResult = { ok: true; requestId?: string } | { ok: false; reason: "not_configured" | "invalid" };

const usable = (secret: string | undefined): secret is string =>
  Boolean(secret && secret.length >= 32 && secret !== process.env.SESSION_SECRET && secret !== process.env.ADMIN_API_SECRET);

/**
 * Keys a token may be signed with; none when the web API isn't set up (it
 * then refuses every call). To change the secret without an outage: set the
 * new one as WEB_API_SECRET_NEXT here, move the website onto it, then make it
 * WEB_API_SECRET and remove the _NEXT.
 */
function webApiKeys(): Uint8Array[] {
  const current = process.env.WEB_API_SECRET;
  if (!usable(current)) return [];
  const next = process.env.WEB_API_SECRET_NEXT;
  return [current, ...(usable(next) ? [next] : [])].map((s) => new TextEncoder().encode(s));
}

export async function verifyWebToken(token: string): Promise<WebTokenResult> {
  const keys = webApiKeys();
  if (!keys.length) return { ok: false, reason: "not_configured" };
  for (const key of keys) {
    try {
      const { payload } = await jwtVerify(token, key, {
        algorithms: ["HS256"],
        issuer: WEB_TOKEN_ISSUER,
        audience: WEB_TOKEN_AUDIENCE,
        requiredClaims: ["iat", "exp"],
        maxTokenAge: `${WEB_TOKEN_MAX_SECONDS}s`,
        clockTolerance: 5,
      });
      if (payload.exp! - payload.iat! > WEB_TOKEN_MAX_SECONDS) return { ok: false, reason: "invalid" };
      const rid = (payload as Record<string, unknown>).rid;
      return { ok: true, requestId: typeof rid === "string" ? rid.slice(0, 100) : undefined };
    } catch {
      // try the next key
    }
  }
  return { ok: false, reason: "invalid" };
}

/**
 * Signs a token the way the website does (TradeSura_Web lib/api/token.ts has
 * its own copy, same claims). Used by tests and local scripts.
 */
export async function signWebToken(opts: { secret?: string; seconds?: number; requestId?: string } = {}) {
  const secret = opts.secret ?? process.env.WEB_API_SECRET;
  if (!secret) throw new Error("WEB_API_SECRET is not set");
  const now = Math.floor(Date.now() / 1000);
  return new SignJWT(opts.requestId ? { rid: opts.requestId } : {})
    .setProtectedHeader({ alg: "HS256" })
    .setIssuer(WEB_TOKEN_ISSUER)
    .setAudience(WEB_TOKEN_AUDIENCE)
    .setIssuedAt(now)
    .setExpirationTime(now + (opts.seconds ?? 60))
    .sign(new TextEncoder().encode(secret));
}
