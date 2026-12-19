import { beforeEach, describe, expect, it } from "vitest";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { deleteExpiredIdempotencyKeys, idempotent } from "@/lib/idempotency";
import { POST as start } from "@/app/api/p/[slug]/start/route";
import { resetDb } from "./helpers";

// Idempotency keys on the sign-up and plan changes, and the sign-up's per-IP brake.

beforeEach(resetDb);

const KEY = "0f8fad5b-d9cb-469f-a165-70867728950e";

function post(body: unknown, headers: Record<string, string> = {}, path = "/api/portal/tok/cancel") {
  return new Request(`http://localhost:3000${path}`, {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify(body),
  });
}

function counter(status = 200) {
  const calls = { n: 0 };
  const work = async () => {
    calls.n += 1;
    return NextResponse.json({ run: calls.n }, { status });
  };
  return { calls, work };
}

describe("idempotent", () => {
  it("runs every time without the header", async () => {
    const { calls, work } = counter();
    await idempotent(post({ a: 1 }), "portal.cancel", work);
    await idempotent(post({ a: 1 }), "portal.cancel", work);
    expect(calls.n).toBe(2);
  });

  it("answers a repeat with the first answer, once", async () => {
    const { calls, work } = counter(201);
    const first = await idempotent(post({ a: 1 }, { "idempotency-key": KEY }), "portal.cancel", work);
    const again = await idempotent(post({ a: 1 }, { "idempotency-key": KEY }), "portal.cancel", work);
    expect(calls.n).toBe(1);
    expect([first.status, await first.json()]).toEqual([201, { run: 1 }]);
    expect([again.status, await again.json(), again.headers.get("idempotent-replayed")]).toEqual([201, { run: 1 }, "true"]);
  });

  it("keeps scopes apart, and refuses the same key with a different request", async () => {
    const { calls, work } = counter();
    await idempotent(post({ a: 1 }, { "idempotency-key": KEY }), "portal.cancel", work);
    await idempotent(post({ a: 1 }, { "idempotency-key": KEY }), "p.start", work);
    expect(calls.n).toBe(2);
    const other = await idempotent(post({ a: 2 }, { "idempotency-key": KEY }), "portal.cancel", work);
    expect(other.status).toBe(422);
    expect(calls.n).toBe(2);
  });

  it("lets a retry run again after a server error or a throw", async () => {
    const failing = counter(502);
    await idempotent(post({ a: 1 }, { "idempotency-key": KEY }), "p.start", failing.work);
    await idempotent(post({ a: 1 }, { "idempotency-key": KEY }), "p.start", failing.work);
    expect(failing.calls.n).toBe(2);
    await expect(idempotent(post({ a: 1 }, { "idempotency-key": KEY }), "p.start", async () => { throw new Error("boom"); })).rejects.toThrow("boom");
    expect(await prisma.idempotencyKey.count()).toBe(0);
  });

  it("tells a repeat to wait while the first is still running", async () => {
    let release!: () => void;
    const slow = idempotent(post({ a: 1 }, { "idempotency-key": KEY }), "p.start", () => new Promise<Response>((r) => { release = () => r(NextResponse.json({ ok: true })); }));
    await new Promise((r) => setTimeout(r, 50));
    const meanwhile = await idempotent(post({ a: 1 }, { "idempotency-key": KEY }), "p.start", counter().work);
    expect([meanwhile.status, meanwhile.headers.get("retry-after")]).toEqual([409, "2"]);
    release();
    expect((await slow).status).toBe(200);
  });

  it("refuses a malformed key", async () => {
    expect((await idempotent(post({}, { "idempotency-key": "short" }), "p.start", counter().work)).status).toBe(400);
  });

  it("forgets keys after a day", async () => {
    await idempotent(post({ a: 1 }, { "idempotency-key": KEY }), "p.start", counter().work);
    expect(await deleteExpiredIdempotencyKeys(new Date(Date.now() + 23 * 3600_000))).toBe(0);
    expect(await deleteExpiredIdempotencyKeys(new Date(Date.now() + 25 * 3600_000))).toBe(1);
  });
});

describe("POST /api/p/{slug}/start", () => {
  it("brakes one IP after 10 starts in 10 minutes", async () => {
    const call = (ip: string) => start(post({}, { "x-forwarded-for": ip }, "/api/p/nobody/start"), { params: Promise.resolve({ slug: "nobody" }) });
    for (let i = 0; i < 10; i++) expect((await call("203.0.113.7")).status).toBe(400);
    const braked = await call("203.0.113.7");
    expect([braked.status, braked.headers.get("retry-after")]).toEqual([429, "600"]);
    expect((await call("203.0.113.8")).status).toBe(400);
  });
});
