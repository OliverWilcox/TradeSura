import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import type { Prisma } from "@/lib/generated/prisma/client";

// Idempotency keys (homeowner website, Phase 3): a POST that sends an
// Idempotency-Key header and is repeated (a double tap, a retry after a
// dropped connection) gets the first answer back instead of running again,
// so a sign-up never makes two plans and a plan change never runs twice.
// Without the header, the route runs as it always has: TradeSura's own pages
// don't send one.
//
// The first request claims the key (status 0) before it runs, so a repeat
// that arrives while it's still running is told to wait rather than run in
// parallel. A 5xx answer frees the key, so a retry runs again. Keys last a
// day (deleteExpiredIdempotencyKeys, from the daily job).

export const IDEMPOTENCY_HEADER = "idempotency-key";
export const IDEMPOTENCY_TTL_MS = 24 * 60 * 60 * 1000;
const KEY = /^[A-Za-z0-9_-]{16,100}$/;
const RUNNING = 0;

function isUniqueViolation(err: unknown): boolean {
  return Boolean(err && typeof err === "object" && (err as { code?: string }).code === "P2002");
}

/**
 * Runs `work` at most once per key. `scope` names the endpoint
 * ("p.start", "portal.cancel"); the request's path and body are hashed, so
 * the same key sent with a different request is refused (422).
 */
export async function idempotent(req: Request, scope: string, work: () => Promise<Response>): Promise<Response> {
  const key = req.headers.get(IDEMPOTENCY_HEADER);
  if (key === null) return work();
  if (!KEY.test(key)) {
    return NextResponse.json({ error: "The Idempotency-Key header must be 16 to 100 letters, digits, dashes or underscores." }, { status: 400 });
  }
  const body = await req.clone().text();
  const requestHash = createHash("sha256").update(`${scope}\n${new URL(req.url).pathname}\n${body}`).digest("hex");

  try {
    await prisma.idempotencyKey.create({
      data: { scope, key, requestHash, status: RUNNING, expiresAt: new Date(Date.now() + IDEMPOTENCY_TTL_MS) },
    });
  } catch (err) {
    if (!isUniqueViolation(err)) throw err;
    const first = await prisma.idempotencyKey.findUnique({ where: { scope_key: { scope, key } } });
    if (!first) return idempotent(req, scope, work); // freed by a failed first try in between
    if (first.requestHash !== requestHash) {
      return NextResponse.json({ error: "That Idempotency-Key was already used for a different request." }, { status: 422 });
    }
    if (first.status === RUNNING) {
      return NextResponse.json({ error: "We're still working on that. Try again in a moment." }, { status: 409, headers: { "Retry-After": "2" } });
    }
    return NextResponse.json(first.body, { status: first.status, headers: { "Idempotent-Replayed": "true" } });
  }

  let res: Response;
  try {
    res = await work();
  } catch (err) {
    await prisma.idempotencyKey.delete({ where: { scope_key: { scope, key } } }).catch(() => {});
    throw err;
  }
  if (res.status >= 500 || !res.headers.get("content-type")?.includes("json")) {
    await prisma.idempotencyKey.delete({ where: { scope_key: { scope, key } } }).catch(() => {});
    return res;
  }
  const json = (await res.clone().json()) as Prisma.InputJsonValue;
  await prisma.idempotencyKey.update({ where: { scope_key: { scope, key } }, data: { status: res.status, body: json } });
  return res;
}

/** The daily job's sweep: keys older than a day. */
export async function deleteExpiredIdempotencyKeys(now = new Date()): Promise<number> {
  return (await prisma.idempotencyKey.deleteMany({ where: { expiresAt: { lt: now } } })).count;
}
