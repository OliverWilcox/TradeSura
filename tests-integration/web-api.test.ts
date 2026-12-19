import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import type { Prisma } from "@/lib/generated/prisma/client";
import { signWebToken } from "@/lib/web-api/token";
import { GET as engineers } from "@/app/api/web/v1/engineers/route";
import { GET as engineer } from "@/app/api/web/v1/engineers/[slug]/route";
import { GET as reviews } from "@/app/api/web/v1/engineers/[slug]/reviews/route";
import { GET as latest } from "@/app/api/web/v1/reviews/latest/route";
import { GET as towns } from "@/app/api/web/v1/towns/route";
import { GET as founding } from "@/app/api/web/v1/towns/[townSlug]/founding/route";
import { GET as letter, HEAD as letterHead } from "@/app/api/web/v1/letters/[code]/route";
import { GET as portal, HEAD as portalHead } from "@/app/api/web/v1/portal/[token]/route";
import { call, resetDb, tokenFor } from "./helpers";
import { makeCustomer, makeEngineer, makePlan } from "./factories";

// /api/web/v1, the homeowner website's read-only API (TradeSura_Web docs/openapi.yaml).

beforeEach(resetDb);

const DAY = 86_400_000;
const daysAgo = (n: number) => new Date(Date.now() - n * DAY);

type Handler<P> = (req: Request, ctx: { params: Promise<P> }) => Promise<Response>;
type CallOptions<P> = { method?: string; query?: Record<string, string>; params?: P; token?: string | null; headers?: Record<string, string> };

/** Calls a route as the website would: signed with WEB_API_SECRET. */
async function web<P extends Record<string, string> = Record<string, never>>(handler: Handler<P>, opts: CallOptions<P> = {}) {
  return call<P>(handler, { path: "/api/web/v1/test", token: await signWebToken(), ...opts });
}

let clauses = 0;
async function clause(code: string, data: Partial<Prisma.ClauseTemplateUncheckedCreateInput> = {}) {
  clauses += 1;
  return prisma.clauseTemplate.upsert({
    where: { code },
    update: {},
    create: { code, title: `${code} title`, bodyText: "Body", kind: "CORE", sortOrder: clauses, ...data },
  });
}

/** A listed engineer: badge, published, a live plan, trading. */
async function listed(data: Partial<Prisma.EngineerUncheckedCreateInput> = {}, tiers: { name: string; price: number; sortOrder: number; codes?: string[]; status?: "LIVE" | "DRAFT" }[] = [{ name: "Care", price: 1500, sortOrder: 1 }]) {
  const e = await makeEngineer({
    town: "Leeds",
    townSlug: "leeds",
    serviceArea: "Leeds, Headingley and Otley",
    gasSafeVerifiedAt: daysAgo(100),
    gasSafeRegisterCheckedAt: daysAgo(99),
    profilePublishedAt: daysAgo(90),
    ...data,
  });
  for (const t of tiers) {
    const tier = await prisma.planTier.create({ data: { engineerId: e.id, name: t.name, priceMonthlyPence: t.price, sortOrder: t.sortOrder, status: t.status ?? "LIVE" } });
    for (const code of t.codes ?? []) await prisma.tierClause.create({ data: { tierId: tier.id, clauseId: (await clause(code)).id } });
  }
  return e;
}

async function review(engineerId: string, data: Partial<Prisma.RatingUncheckedCreateInput> = {}) {
  return prisma.rating.create({
    data: { engineerId, requestToken: `rt-${Math.random().toString(36).slice(2)}`, stars: 5, comment: "Great service", customerName: "Sarah J.", ratedAt: daysAgo(5), ...data },
  });
}

describe("who may call", () => {
  it("refuses a call with no token, a wrong secret or an admin token", async () => {
    expect((await call(engineers, { token: null })).status).toBe(401);
    expect((await call(engineers, { token: await signWebToken({ secret: "x".repeat(40) }) })).status).toBe(401);
    const admin = await call(engineers, { token: await tokenFor() });
    expect(admin.status).toBe(401);
    expect(admin.body).toEqual({ error: { code: "UNAUTHENTICATED", message: expect.any(String) } });
  });

  it("refuses a token that lives longer than two minutes", async () => {
    expect((await web(engineers, { token: await signWebToken({ seconds: 600 }) })).status).toBe(401);
  });

  it("answers 503 when the server has no secret", async () => {
    const secret = process.env.WEB_API_SECRET;
    delete process.env.WEB_API_SECRET;
    try {
      const res = await call(engineers, { token: "anything" });
      expect(res.status).toBe(503);
      expect(res.body.error.code).toBe("NOT_CONFIGURED");
    } finally {
      process.env.WEB_API_SECRET = secret;
    }
  });

  it("never caches and echoes the request id", async () => {
    const res = await web(engineers, { headers: { "x-request-id": "req-123" } });
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(res.headers.get("x-request-id")).toBe("req-123");
  });

  it("answers a bad query as VALIDATION with the fields in details", async () => {
    const res = await web(engineers, { query: { size: "999" } });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("VALIDATION");
    expect(res.body.error.details.fields.size).toEqual([expect.any(String)]);
  });
});

describe("GET /engineers", () => {
  it("lists only engineers TradeSura lists, a page at a time, with no private fields", async () => {
    const a = await listed({ slug: "a-heating" });
    await listed({ slug: "b-heating" });
    await listed({ slug: "unpublished", profilePublishedAt: null });
    await listed({ slug: "paused", pausedAt: daysAgo(1) });
    await listed({ slug: "no-plan" }, [{ name: "Draft", price: 1000, sortOrder: 1, status: "DRAFT" }]);
    await listed({ slug: "staff", ownerId: a.id });

    const res = await web(engineers, { query: { size: "1" } });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ page: 1, size: 1, total: 2 });
    expect(res.body.items.map((e: { slug: string }) => e.slug)).toEqual(["a-heating"]);
    const second = await web(engineers, { query: { size: "1", page: "2" } });
    expect(second.body.items.map((e: { slug: string }) => e.slug)).toEqual(["b-heating"]);

    const text = JSON.stringify(res.body);
    for (const secret of [a.email, a.phone, a.postcode, a.gasSafeNo, a.lastName]) expect(text).not.toContain(String(secret));
  });

  it("carries the facts the website ranks and shows by", async () => {
    const e = await listed({ slug: "facts", vatRegistered: true }, [
      { name: "Landlord", price: 2500, sortOrder: 2, codes: ["CP12"] },
      { name: "Basic", price: 1200, sortOrder: 1 },
    ]);
    await prisma.topSpot.create({ data: { engineerId: e.id, townSlug: "leeds", heldFrom: daysAgo(10) } });
    await prisma.topSpot.create({ data: { engineerId: e.id, townSlug: "otley", heldFrom: daysAgo(20), releasedAt: daysAgo(1) } });
    const customer = await makeCustomer(e.id);
    await makePlan(e.id, customer.id);
    await makePlan(e.id, customer.id, { cancelRequestedAt: daysAgo(1) });
    await review(e.id, { stars: 5, ratedAt: daysAgo(3) });
    await review(e.id, { stars: 4, ratedAt: daysAgo(2) });
    await review(e.id, { stars: 1, ratedAt: daysAgo(1), heldAt: daysAgo(1) });

    const [item] = (await web(engineers)).body.items;
    expect(item).toMatchObject({
      slug: "facts",
      town: "Leeds",
      townSlug: "leeds",
      vatRegistered: true,
      founding: false,
      topSpots: [{ townSlug: "leeds", heldFrom: expect.any(String) }],
      payingCustomers: 1,
      rating: { average: 4.5, count: 2 },
    });
    expect(item.plans).toEqual([
      { tierId: expect.any(String), name: "Basic", priceMonthlyPence: 1200, landlord: false },
      { tierId: expect.any(String), name: "Landlord", priceMonthlyPence: 2500, landlord: true },
    ]);
    expect(new Date(item.lastRatedAt).getTime()).toBeGreaterThan(daysAgo(2.5).getTime());
  });
});

describe("GET /engineers/{slug}", () => {
  it("answers a listed engineer's profile, with the Call number only when the button is on", async () => {
    const e = await listed({ slug: "dave", enquiryPhone: "+447700900111", qualificationConfirmations: { GAS_FIRE_SERVICE: "2026-11-01" } });
    for (let i = 0; i < 5; i++) await review(e.id, { stars: i === 0 ? 3 : 5, ratedAt: daysAgo(10 - i) });

    const res = await web(engineer, { params: { slug: "dave" } });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ kind: "engineer", listed: true, callPhone: "+447700900111", qualifications: ["GAS_FIRE_SERVICE"], distribution: [4, 0, 1, 0, 0] });
    expect(res.body.latestReviews).toHaveLength(4);
    expect(res.body.tiers[0]).toMatchObject({ name: "Care", priceMonthlyPence: 1500, recommended: false, customLabels: [], clauseRates: {}, clauses: [] });

    await prisma.engineer.update({ where: { id: e.id }, data: { showCallButton: false } });
    expect((await web(engineer, { params: { slug: "dave" } })).body.callPhone).toBeNull();
  });

  it("answers plans only for a trading engineer who isn't listed yet", async () => {
    await listed({ slug: "new-one", profilePublishedAt: null, enquiryPhone: "+447700900222" });
    const res = await web(engineer, { params: { slug: "new-one" } });
    expect(res.body).toMatchObject({ kind: "engineer", listed: false, callPhone: null, latestReviews: [] });
    expect(res.body.tiers).toHaveLength(1);
  });

  it("says whether sign-ups are open, by the same gates as /api/p/{slug}/start", async () => {
    const e = await listed({ slug: "gates", stripeAccountId: "acct_web_gates", stripeChargesEnabled: true });
    const open = async () => (await web(engineer, { params: { slug: "gates" } })).body.takingSignups;
    expect(await open()).toBe(true);
    await prisma.engineer.update({ where: { id: e.id }, data: { stripeChargesEnabled: false } });
    expect(await open()).toBe(false);
    await prisma.engineer.update({ where: { id: e.id }, data: { stripeChargesEnabled: true, stripeAccountId: null } });
    expect(await open()).toBe(false);
    await prisma.engineer.update({ where: { id: e.id }, data: { stripeAccountId: "acct_web_gates", gasSafeVerifiedAt: null } });
    expect(await open()).toBe(false);
  });

  it("answers moved for an old slug, and 404 for gone or unknown ones", async () => {
    await listed({ slug: "new-name", previousSlugs: ["old-name"] });
    await listed({ slug: "left", leftAt: daysAgo(1) });
    expect((await web(engineer, { params: { slug: "old-name" } })).body).toEqual({ kind: "moved", slug: "new-name" });
    for (const slug of ["left", "nobody", "Bad Slug!"]) {
      const res = await web(engineer, { params: { slug } });
      expect(res.status).toBe(404);
      expect(res.body.error.code).toBe("NOT_FOUND");
    }
  });
});

describe("reviews", () => {
  it("pages a listed engineer's counted reviews, newest first, first names and towns only", async () => {
    const e = await listed({ slug: "rev" });
    const customer = await makeCustomer(e.id, { firstName: "Sarah", lastName: "Jones" });
    await prisma.property.create({ data: { customerId: customer.id, addressLine1: "1 High St", town: "Headingley", postcode: "LS6 1AA" } });
    const plan = await makePlan(e.id, customer.id);
    const offer = await prisma.offerSession.create({ data: { token: "offer-1", engineerId: e.id, reason: "boiler_service", channel: "show" } });
    await review(e.id, { ratedAt: daysAgo(3), planId: plan.id, comment: "Lovely" });
    await review(e.id, { ratedAt: daysAgo(2), offerSessionId: offer.id, source: "offer", customerName: "Tom B." });
    await review(e.id, { ratedAt: daysAgo(1), removedAt: daysAgo(1) });

    const res = await web(reviews, { params: { slug: "rev" }, query: { size: "1" } });
    expect(res.body).toMatchObject({ slug: "rev", page: 1, size: 1, total: 2, rating: { average: 5, count: 2 }, distribution: [2, 0, 0, 0, 0] });
    expect(res.body.items[0]).toMatchObject({ customerFirstName: "Tom", town: null, visit: { serviceKind: null, offerReason: "boiler_service" } });
    const older = await web(reviews, { params: { slug: "rev" }, query: { size: "1", page: "2" } });
    expect(older.body.items[0]).toMatchObject({ customerFirstName: "Sarah", town: "Headingley", comment: "Lovely" });
    expect(JSON.stringify(older.body)).not.toMatch(/Jones|J\.|High St|LS6/);
  });

  it("404s for an engineer who isn't listed", async () => {
    await listed({ slug: "hidden", profilePublishedAt: null });
    expect((await web(reviews, { params: { slug: "hidden" } })).status).toBe(404);
  });

  it("gives Home one review with words per listed engineer, newest first", async () => {
    const a = await listed({ slug: "a" });
    const b = await listed({ slug: "b" });
    const hidden = await listed({ slug: "hidden", profilePublishedAt: null });
    await review(a.id, { ratedAt: daysAgo(5), comment: "A older" });
    await review(a.id, { ratedAt: daysAgo(1), comment: "A newest" });
    await review(b.id, { ratedAt: daysAgo(3), comment: "B words" });
    await review(b.id, { ratedAt: daysAgo(2), comment: null });
    await review(hidden.id, { ratedAt: daysAgo(1), comment: "Not listed" });

    const res = await web(latest, { query: { limit: "5" } });
    expect(res.body.items.map((r: { comment: string }) => r.comment)).toEqual(["A newest", "B words"]);
    expect(res.body.items[0].engineer).toEqual({ slug: "a", firstName: "Dave", tradingName: a.tradingName, logoUrl: null });
  });
});

describe("towns and Founding places", () => {
  it("lists town pages with admin's holds, and counts free places", async () => {
    await prisma.townPage.createMany({ data: [{ slug: "leeds", name: "Leeds" }, { slug: "otley", name: "Otley", heldAt: daysAgo(1) }] });
    const e = await listed();
    await prisma.topSpot.create({ data: { engineerId: e.id, townSlug: "leeds" } });

    expect((await web(towns)).body).toMatchObject({ total: 2, items: [{ slug: "leeds", name: "Leeds", held: false }, { slug: "otley", name: "Otley", held: true }] });
    expect((await web(founding, { params: { townSlug: "leeds" } })).body).toEqual({ townSlug: "leeds", placesLeft: 2, perTown: 3 });
    expect((await web(founding, { params: { townSlug: "otley" } })).body.placesLeft).toBe(3);
  });
});

describe("letters", () => {
  beforeEach(async () => {
    await prisma.claimCode.createMany({
      data: [
        { code: "LEEDS-7Q4K", firstName: "Dave", businessName: "Dave's Heating", town: "Leeds", letterBatch: "B1", variantCell: "A", mailingAddress: "1 Secret Rd" },
        { code: "OTLEY-2B3C", firstName: "Ann", businessName: "Ann's Gas", town: "Otley", letterBatch: "B1", variantCell: "A", suppressedAt: daysAgo(1) },
      ],
    });
  });

  it("shows only what's printed on the letter, however the code is typed", async () => {
    const res = await web(letter, { params: { code: "leeds 7q4k" } });
    expect(res.body).toEqual({ code: "LEEDS-7Q4K", personalised: true, businessName: "Dave's Heating", town: "Leeds" });
    expect(JSON.stringify(res.body)).not.toContain("Secret");
  });

  it("doesn't personalise a letter whose recipient opted out", async () => {
    expect((await web(letter, { params: { code: "OTLEY-2B3C" } })).body).toEqual({ code: "OTLEY-2B3C", personalised: false, businessName: null, town: null });
  });

  it("answers HEAD with 200 or 404 and no body", async () => {
    const found = await web(letterHead, { method: "HEAD", params: { code: "LEEDS-7Q4K" } });
    expect([found.status, found.body]).toEqual([200, ""]);
    const missing = await web(letterHead, { method: "HEAD", params: { code: "LEEDS-0000" } });
    expect([missing.status, missing.body]).toEqual([404, ""]);
    expect((await web(letter, { params: { code: "LEEDS-0000" } })).status).toBe(404);
  });
});

describe("plan pages", () => {
  it("answers the plan's facts with the customer's first name only", async () => {
    const e = await listed({ slug: "dave" });
    const tier = await prisma.planTier.findFirstOrThrow({ where: { engineerId: e.id } });
    const customer = await makeCustomer(e.id, { firstName: "Jane", lastName: "Private" });
    await makePlan(e.id, customer.id, {
      ref: "TSH-4283",
      portalToken: "tok_abcdefghijkl",
      tierId: tier.id,
      paymentsCleared: 2,
      renewsAt: new Date("2027-01-05T00:00:00Z"),
      agreedTier: { name: "Care as agreed", isRecommended: true, clauses: [{ code: "SERVICE", title: "Annual service", bodyText: "x", sortOrder: 1 }] },
    });

    const res = await web(portal, { params: { token: "tok_abcdefghijkl" } });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      planNumber: "TSH-4283",
      status: "ACTIVE",
      firstName: "Jane",
      engineerSlug: "dave",
      tierId: tier.id,
      priceMonthlyPence: 1500,
      billingInterval: "month",
      paymentsCleared: 2,
      nextPaymentAt: "2027-01-05T00:00:00.000Z",
      passportOpen: false,
      agreedTier: { name: "Care as agreed", recommended: true, clauses: [{ code: "SERVICE", title: "Annual service", note: null, sortOrder: 1 }] },
    });
    expect(JSON.stringify(res.body)).not.toMatch(/Private|example\.test|\+447/);
  });

  it("answers HEAD with 200 or 404, and 404 for a malformed token", async () => {
    const e = await listed();
    const customer = await makeCustomer(e.id);
    await makePlan(e.id, customer.id, { portalToken: "tok_abcdefghijkl" });
    expect((await web(portalHead, { method: "HEAD", params: { token: "tok_abcdefghijkl" } })).status).toBe(200);
    expect((await web(portalHead, { method: "HEAD", params: { token: "tok_zzzzzzzzzzzz" } })).status).toBe(404);
    expect((await web(portal, { params: { token: "../etc" } })).status).toBe(404);
  });
});
