import { NextResponse } from "next/server";
import { AdminApiError, fromDatabase } from "@/lib/admin-api/route";
import { verifyWebToken } from "@/lib/web-api/token";

// The one wrapper every /api/web/v1 route uses: the website's token, then the
// handler. Read-only, server to server (TradeSura_Web docs/openapi.yaml).
// Every failure is { error: { code, message, details? } } and never a stack
// trace; field errors go in details.fields. Answers are never cached and carry
// X-Request-Id. Query parsing and database refusals are shared with the admin
// API (lib/admin-api/route.ts), whose errors are turned into this shape.

const REQUEST_ID = /^[\w.:-]{1,100}$/;

export const webNotFound = (message: string) => new AdminApiError(404, "NOT_FOUND", message);

export type WebRouteContext<P> = { req: Request; params: P; requestId: string };

const NUL = "\u0000";

export function webRoute<P extends Record<string, string> = Record<string, never>>(handler: (ctx: WebRouteContext<P>) => Promise<unknown>) {
  return async (req: Request, ctx?: { params: Promise<P> }): Promise<Response> => {
    const sent = req.headers.get("x-request-id");
    const requestId = sent && REQUEST_ID.test(sent) ? sent : crypto.randomUUID();
    const headers = { "Cache-Control": "no-store", "X-Request-Id": requestId };
    try {
      const auth = req.headers.get("authorization");
      if (!auth?.startsWith("Bearer ")) throw new AdminApiError(401, "UNAUTHENTICATED", "This API is for the TradeSura website.");
      const verified = await verifyWebToken(auth.slice(7));
      if (!verified.ok) {
        throw verified.reason === "not_configured"
          ? new AdminApiError(503, "NOT_CONFIGURED", "The website API isn't set up on this server.")
          : new AdminApiError(401, "UNAUTHENTICATED", "This API is for the TradeSura website.");
      }
      const params = (ctx?.params ? await ctx.params : {}) as P;
      if (Object.values(params).some((v) => typeof v === "string" && v.includes(NUL))) {
        throw new AdminApiError(400, "VALIDATION", "That contains a character that isn't allowed.");
      }
      const result = await handler({ req, params, requestId });
      if (result instanceof Response) {
        for (const [k, v] of Object.entries(headers)) if (!result.headers.has(k)) result.headers.set(k, v);
        return result;
      }
      return NextResponse.json(result, { headers });
    } catch (caught) {
      const err = caught instanceof AdminApiError ? caught : (fromDatabase(caught) ?? caught);
      if (err instanceof AdminApiError) {
        if (err.code === "TIMEOUT") console.error(`[web-api] ${req.method} ${new URL(req.url).pathname} timed out (request ${requestId})`);
        // A HEAD answer has no body; its status says it all.
        if (req.method === "HEAD") return new Response(null, { status: err.status, headers });
        return NextResponse.json(
          { error: { code: err.code, message: err.message, ...(err.fields ? { details: { fields: err.fields } } : {}) } },
          { status: err.status, headers },
        );
      }
      // The path is logged without its last part: on /portal/{token} and
      // /letters/{code} that part is a secret.
      const path = new URL(req.url).pathname.replace(/\/[^/]*$/, "/…");
      console.error(`[web-api] ${req.method} ${path} failed (request ${requestId}):`, err);
      if (req.method === "HEAD") return new Response(null, { status: 500, headers });
      return NextResponse.json({ error: { code: "INTERNAL", message: "Something went wrong. Try again." } }, { status: 500, headers });
    }
  };
}

/** A HEAD answer: found (200) or not (404), with no body. */
export function exists(found: boolean): Response {
  if (!found) throw webNotFound("Not found.");
  return new Response(null, { status: 200 });
}
