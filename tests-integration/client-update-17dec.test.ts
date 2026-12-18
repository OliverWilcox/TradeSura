import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type Stripe from "stripe";
import { prisma } from "@/lib/db";
import { GET as inboxRoute } from "@/app/api/admin/v1/inbox/route";
import { POST as resolveRoute } from "@/app/api/admin/v1/inbox/resolve/route";
import { GET as noticesRoute } from "@/app/api/admin/v1/customers/[customerId]/notices/route";
import { GET as noticesExport } from "@/app/api/admin/v1/customers/[customerId]/notices/export/route";
import { GET as customerRoute } from "@/app/api/admin/v1/customers/[customerId]/route";
import { GET as reviewsRoute } from "@/app/api/admin/v1/reviews/route";
import { POST as flagRoute } from "@/app/api/admin/v1/reviews/[ratingId]/flag/route";
import { POST as holdRoute } from "@/app/api/admin/v1/reviews/[ratingId]/hold/route";
import { POST as keepRoute } from "@/app/api/admin/v1/reviews/[ratingId]/keep/route";
import { POST as removeRoute } from "@/app/api/admin/v1/reviews/[ratingId]/remove/route";
import { GET as engineerReviews } from "@/app/api/admin/v1/engineers/[engineerId]/reviews/route";
import { GET as referrersRoute } from "@/app/api/admin/v1/referrals/route";
import { GET as payoutsRoute } from "@/app/api/admin/v1/referrals/payouts/route";
import { GET as batchesRoute } from "@/app/api/admin/v1/letters/batches/route";
import { requestCancel } from "@/lib/cancel-plan";
import { sendEmail } from "@/lib/email";
import { publicRatings, ratingSummary, reportRating } from "@/lib/ratings";
import { recordRenewalFromInvoice, syncRenewalFromStripe } from "@/lib/plan-billing";
import { CURRENT_TERMS_VERSION } from "@/lib/terms";
import { call, CHECKER, resetDb, withPermissions } from "./helpers";
import { makeCustomer, makeEngineer, makePlan, TEST_CARD_URL } from "./factories";

vi.mock("@/lib/sms", async (original) => ({
  ...(await original<typeof import("@/lib/sms")>()),
  sendSms: vi.fn(async () => ({ sent: true, delivered: true, id: "sms_test" })),
  notifyEngineer: vi.fn(async () => true),
}));
vi.mock("@/lib/push", () => ({ sendPushNotification: vi.fn(async () => undefined) }));

beforeEach(async () => {
  await resetDb();
  vi.stubEnv("RESEND_API_KEY", "");
});
afterEach(() => vi.unstubAllEnvs());

const DAY = 86_400_000;
const daysAgo = (n: number) => new Date(Date.now() - n * DAY);
const inDays = (n: number) => new Date(Date.now() + n * DAY);
const SUPPORT = withPermissions("inbox:read", "inbox:resolve", "customers:read", "verification:read");

describe("the Needs action inbox", () => {
  async function inboxFixture() {
    const e = await makeEngineer({ tradingName: "Ash Gas", gasSafeVerifiedAt: daysAgo(90) });
    const c = await makeCustomer(e.id, { firstName: "Sarah", lastName: "Jones" });
    const plan = await makePlan(e.id, c.id, { activatedAt: daysAgo(60) });
    const problem = await prisma.event.create({ data: { name: "problem_reported", actorType: "CUSTOMER", actorId: c.id, ts: daysAgo(1), meta: { planId: plan.id, message: "The boiler is making a noise" } } });
    const safety = await prisma.event.create({ data: { name: "safety_complaint", actorType: "CUSTOMER", actorId: c.id, ts: daysAgo(2), meta: { planId: plan.id, customerId: c.id, reason: "Smelt gas after the visit" } } });
    const old = await prisma.event.create({ data: { name: "problem_reported", actorType: "CUSTOMER", actorId: c.id, ts: daysAgo(200), meta: { planId: plan.id, message: "Long ago" } } });

    const tester = await makeEngineer({ gasSafeVerifiedAt: daysAgo(90) });
    await prisma.adminTestMark.create({ data: { subjectType: "engineer", subjectId: tester.id, adminId: "a", adminName: "A" } });
    const testCustomer = await makeCustomer(tester.id);
    await prisma.event.create({ data: { name: "problem_reported", actorType: "CUSTOMER", actorId: testCustomer.id, ts: daysAgo(1), meta: { message: "Test" } } });

    const failing = await makeCustomer(e.id, { firstName: "Tom", lastName: "Reid" });
    const failedPlan = await makePlan(e.id, failing.id, { priceMonthlyPence: 2000, activatedAt: daysAgo(90), paymentFailedAt: daysAgo(8) });
    const recovered = await makeCustomer(e.id);
    await makePlan(e.id, recovered.id, { activatedAt: daysAgo(90), paymentFailedAt: daysAgo(8), paymentRecoveredAt: daysAgo(5) });
    const yearly = await makeCustomer(e.id);
    await makePlan(e.id, yearly.id, { priceMonthlyPence: 1000, billingInterval: "year", activatedAt: daysAgo(90), paymentFailedAt: daysAgo(1) });

    await makeEngineer({ gasSafeCardUrl: TEST_CARD_URL });

    await prisma.townPage.create({ data: { slug: "holmfirth", name: "Holmfirth" } });
    const base = { firstName: "Sam", letterBatch: "2026-12-A", variantCell: "A", town: "Holmfirth", tradingTownSlug: "holmfirth" };
    await prisma.claimCode.createMany({
      data: [
        { ...base, code: "SMITH-AAAA", businessName: "Ending Gas", claimedAt: daysAgo(20), reservedUntil: inDays(3) },
        { ...base, code: "SMITH-BBBB", businessName: "New Gas", claimedAt: daysAgo(2), reservedUntil: inDays(40) },
        { ...base, code: "SMITH-CCCC", businessName: "Old Gas", claimedAt: daysAgo(30), reservedUntil: inDays(40) },
      ],
    });
    const holder = await makeEngineer({ tradingName: "Spot Holder", gasSafeVerifiedAt: daysAgo(55) });
    const spot = await prisma.topSpot.create({ data: { townSlug: "holmfirth", engineerId: holder.id, heldFrom: daysAgo(50) } });
    const safe = await makeEngineer({ gasSafeVerifiedAt: daysAgo(55) });
    await prisma.topSpot.create({ data: { townSlug: "holmfirth", engineerId: safe.id, heldFrom: daysAgo(10) } });
    const released = await prisma.topSpot.create({ data: { townSlug: "holmfirth", engineerId: safe.id, heldFrom: daysAgo(70), releasedAt: daysAgo(3), releaseReason: "no_customer" } });
    return { e, c, plan, problem, safety, old, failing, failedPlan, spot, released };
  }

  it("lists reports (safety complaints first), the verification queue, failed payments and Founding reservations", async () => {
    const f = await inboxFixture();
    const res = await call(inboxRoute);
    expect(res.status).toBe(200);
    const { reports, verification, payments, founding } = res.body;

    expect(reports.items.map((i: { key: string }) => i.key)).toEqual([`report:${f.safety.id}`, `report:${f.problem.id}`]);
    expect(reports.items[1]).toMatchObject({ kind: "problem_report", message: "The boiler is making a noise", urgent: false, customer: { id: f.c.id, name: "Sarah Jones" }, link: { type: "customer", id: f.c.id } });
    expect(reports.items[0]).toMatchObject({ kind: "safety_complaint", title: "Safety complaint", message: "Smelt gas after the visit", urgent: true });
    expect(reports).toMatchObject({ total: 2, urgent: 1, page: 1, pageCount: 1, size: 50 });

    expect(verification.counts.card).toBe(1);
    expect(verification.total).toBeGreaterThanOrEqual(1);

    expect(payments.total).toBe(2);
    expect(payments.items[0]).toMatchObject({ kind: "failed_payment", customer: { name: "Tom Reid" }, amountPence: 2000, urgent: true });
    expect(payments.items[1]).toMatchObject({ amountPence: 11000, urgent: false });

    const kinds = founding.items.map((i: { kind: string; detail: string }) => [i.kind, i.detail]);
    expect(kinds).toEqual(
      expect.arrayContaining([
        ["reservation_ending", expect.stringContaining("Ending Gas")],
        ["reservation_new", expect.stringContaining("New Gas")],
        ["spot_ending", "Holmfirth · no customer signed yet"],
        ["spot_released", "Holmfirth · no customer in time"],
      ]),
    );
    expect(kinds.some(([, d]: [string, string]) => d.includes("Old Gas"))).toBe(false);
    expect(founding.items.find((i: { kind: string }) => i.kind === "spot_ending")).toMatchObject({ engineer: { name: "Spot Holder" }, link: { type: "town", id: "holmfirth" } });
  });

  it("shows only the sections the admin may see", async () => {
    await inboxFixture();
    const support = (await call(inboxRoute, { as: SUPPORT })).body;
    expect(support.reports).not.toBeNull();
    expect(support.founding).toBeNull();
    const checker = await call(inboxRoute, { as: { ...CHECKER, permissions: ["inbox:read", "verification:read"] } });
    expect(checker.status).toBe(200);
    expect(checker.body).toMatchObject({ reports: null, payments: null, founding: null });
    expect(checker.body.verification).not.toBeNull();
    expect((await call(inboxRoute, { as: CHECKER })).status).toBe(403);
  });

  it("marks an item as handled once, with the note, and stops listing it", async () => {
    const f = await inboxFixture();
    const key = `report:${f.problem.id}`;
    const res = await call(resolveRoute, { body: { key, note: "Called Sarah, engineer booked" } });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ key, resolved: true });
    const after = (await call(inboxRoute)).body;
    expect(after.reports.items.map((i: { key: string }) => i.key)).not.toContain(key);
    expect(after.handled[0]).toMatchObject({ key, title: "Problem report: Sarah Jones", note: "Called Sarah, engineer booked", by: "Test Super" });

    expect((await call(resolveRoute, { body: { key } })).status).toBe(409);
    expect((await call(resolveRoute, { body: { key: `report:${f.old.id}` } })).status).toBe(404);
    expect((await call(resolveRoute, { body: { key: "report:nothing-here" } })).status).toBe(404);
    expect((await call(resolveRoute, { body: { key: "dashboard:everything" } })).status).toBe(400);
    expect((await call(resolveRoute, { body: { key: `spot_ending:${f.spot.id}` }, as: SUPPORT })).status).toBe(404);
    expect((await call(resolveRoute, { body: { key: `spot_ending:${f.spot.id}` } })).status).toBe(200);
    expect((await call(resolveRoute, { body: { key: `report:${f.safety.id}` }, as: withPermissions("inbox:read", "customers:read") })).status).toBe(403);
  });

  it("brings a failed payment back if it fails again after being handled", async () => {
    const f = await inboxFixture();
    const first = (await call(inboxRoute)).body.payments.items.find((i: { customer: { id: string } }) => i.customer.id === f.failing.id);
    expect((await call(resolveRoute, { body: { key: first.key } })).status).toBe(200);
    expect((await call(inboxRoute)).body.payments.total).toBe(1);
    await prisma.plan.update({ where: { id: f.failedPlan.id }, data: { paymentFailedAt: daysAgo(0) } });
    expect((await call(inboxRoute)).body.payments.total).toBe(2);
  });
});

describe("a customer's notices", () => {
  async function cancelled() {
    const e = await makeEngineer({ tradingName: "Ash Gas", gasSafeVerifiedAt: daysAgo(90) });
    const c = await makeCustomer(e.id, { firstName: "Sarah", lastName: "Jones", email: "sarah@example.test" });
    const plan = await makePlan(e.id, c.id, {
      activatedAt: daysAgo(3),
      coolingOffEndsAt: inDays(11),
      termsVersion: CURRENT_TERMS_VERSION,
      termsAgreedAt: daysAgo(3),
      portalToken: "PortalTokenAbc123XYZ",
    });
    await prisma.outboundSms.create({
      data: { engineerId: e.id, customerId: c.id, toPhone: c.phone, senderName: "Ash Gas", body: "Welcome! Your plan: https://tradesura.com/portal/PortalTokenAbc123XYZ", class: "TRANSACTIONAL", status: "SENT", sendAfter: daysAgo(3), sentAt: daysAgo(3), deliveredAt: daysAgo(3), cancelKey: `welcome:${plan.id}` },
    });
    await prisma.outboundSms.create({ data: { engineerId: e.id, customerId: c.id, toPhone: c.phone, senderName: "Ash Gas", body: "Queued, never sent", class: "MARKETING", status: "QUEUED", sendAfter: inDays(2) } });
    const result = await requestCancel(plan.id, { source: "customer", reason: "moving" });
    expect(result.ok).toBe(true);
    return { e, c, plan };
  }

  it("is the evidence log: terms, cooling-off, the request, the end date, the email and the texts", async () => {
    const { c, plan } = await cancelled();
    const res = await call(noticesRoute, { params: { customerId: c.id } });
    expect(res.status).toBe(200);
    const byType = new Map(res.body.items.map((n: { type: string }) => [n.type, n]));
    expect(byType.get("cancellation_request_received")).toMatchObject({ title: "Cancellation request received", channel: "screen", status: "recorded", detail: "Reason: Moving house", actor: "customer", planRef: plan.ref, derived: false });
    expect(byType.get("cancellation_end_date_confirmed")).toMatchObject({ channel: "screen", status: "sent", detail: expect.stringContaining("cooling-off") });
    expect(byType.get("email_cancellation_confirmed")).toMatchObject({ channel: "email", status: "not_sent", to: expect.not.stringContaining("sarah@"), subject: expect.stringContaining(plan.ref), detail: "Email wasn't set up, so it wasn't sent." });
    expect((byType.get("email_cancellation_confirmed") as { body: string }).body).toContain("cancelled");
    expect(byType.get("terms_agreed")).toMatchObject({ detail: `Terms version ${CURRENT_TERMS_VERSION}`, derived: true });
    expect(byType.get("cooling_off_started")).toMatchObject({ detail: expect.stringMatching(/^Cooling-off ends on /) });
    expect(byType.get("plan_cancelled")).toMatchObject({ actor: "customer" });
    const text = byType.get("text") as { title: string; status: string; body: string; to: string };
    expect(text).toMatchObject({ title: "Welcome text", status: "delivered" });
    expect(text.body).not.toContain("PortalTokenAbc123XYZ");
    expect(text.to).not.toBe(c.phone);
    expect(res.body.items.filter((n: { type: string }) => n.type === "text")).toHaveLength(1);
    expect(res.body.items.filter((n: { type: string }) => n.type === "cancellation_request_received")).toHaveLength(1);
    const ats = res.body.items.map((n: { at: string }) => n.at);
    expect([...ats].sort().reverse()).toEqual(ats);
  });

  it("stores the email without the customer's link codes, and logs only customer notices", async () => {
    const { c } = await cancelled();
    const [row] = await prisma.outboundEmail.findMany({ where: { customerId: c.id } });
    expect(row).toMatchObject({ kind: "cancellation_confirmed", status: "not_configured", toEmail: "sarah@example.test" });
    expect(row!.body).toMatch(/Rejoin \(https?:\/\/[^)]*\/rejoin\/…\)/);
    expect(row!.body).not.toMatch(/<[a-z]/i);
    await sendEmail({ to: "someone@example.test", subject: "Your sign-in code", html: "<p>123456</p>" });
    expect(await prisma.outboundEmail.count()).toBe(1);
  });

  it("works out the request and end date for a plan cancelled before they were recorded", async () => {
    const e = await makeEngineer();
    const c = await makeCustomer(e.id);
    const plan = await makePlan(e.id, c.id, { activatedAt: daysAgo(90), status: "CANCELLED", cancelledAt: daysAgo(10), cancelEffectiveAt: daysAgo(10) });
    await prisma.cancelRequest.create({ data: { planId: plan.id, engineerId: e.id, reason: "too_expensive", outcome: "cancelled", source: "engineer_logged", createdAt: daysAgo(40) } });
    const items = (await call(noticesRoute, { params: { customerId: c.id } })).body.items;
    expect(items.find((n: { type: string }) => n.type === "cancellation_request_received")).toMatchObject({ derived: true, actor: "engineer", detail: "Reason: Too expensive" });
    expect(items.find((n: { type: string }) => n.type === "cancellation_end_date_confirmed")).toMatchObject({ derived: true, title: "End date set" });
  });

  it("pages, exports as NDJSON for data:export only, and is 404 for a customer that isn't there", async () => {
    const { c } = await cancelled();
    const all = (await call(noticesRoute, { params: { customerId: c.id } })).body;
    const page = (await call(noticesRoute, { params: { customerId: c.id }, query: { page: "2", size: "2" } })).body;
    expect(page).toMatchObject({ page: 2, size: 2, total: all.total });
    expect(page.items).toEqual(all.items.slice(2, 4));

    const exported = await call(noticesExport, { params: { customerId: c.id } });
    expect(exported.status).toBe(200);
    const lines = (exported.body as string).trim().split("\n").map((l) => JSON.parse(l));
    expect(lines.at(-1)).toEqual({ end: true, count: all.total });
    expect(lines.slice(0, -1)).toEqual(all.items);

    expect((await call(noticesExport, { params: { customerId: c.id }, as: withPermissions("customers:read") })).status).toBe(403);
    expect((await call(noticesExport, { params: { customerId: "cm000000000000000000000000" } })).status).toBe(404);
    expect((await call(noticesRoute, { params: { customerId: "cm000000000000000000000000" } })).status).toBe(404);
    expect((await call(noticesRoute, { params: { customerId: c.id }, as: withPermissions("engineers:read") })).status).toBe(403);
  });
});

describe("terms and renewal on the customer record", () => {
  it("shows the terms version, the cooling-off end and the next renewal, from Stripe when it said", async () => {
    const e = await makeEngineer();
    const c = await makeCustomer(e.id);
    const monthly = await makePlan(e.id, c.id, { activatedAt: daysAgo(40), coolingOffEndsAt: daysAgo(26), termsVersion: "draft-2026-01-01", termsAgreedAt: daysAgo(40) });
    const stripe = await makePlan(e.id, c.id, { activatedAt: daysAgo(5), coolingOffEndsAt: inDays(9), renewsAt: inDays(9), termsVersion: CURRENT_TERMS_VERSION, termsAgreedAt: daysAgo(5) });
    const yearly = await makePlan(e.id, c.id, { billingInterval: "year", activatedAt: daysAgo(350), coolingOffEndsAt: daysAgo(336) });
    await prisma.event.create({ data: { name: "yearly_renewal_notice", actorType: "SYSTEM", ts: daysAgo(1), meta: { planId: yearly.id, renewsOn: inDays(29).toISOString().slice(0, 10) } } });
    const ending = await makePlan(e.id, c.id, { activatedAt: daysAgo(40), coolingOffEndsAt: daysAgo(26), cancelRequestedAt: daysAgo(1), cancelEffectiveAt: inDays(2) });

    const plans = new Map((await call(customerRoute, { params: { customerId: c.id } })).body.plans.map((p: { id: string }) => [p.id, p]));
    const of = (id: string) => plans.get(id) as { terms: Record<string, unknown>; renewal: Record<string, unknown>; coolingOffEndsAt: string };
    expect(of(monthly.id).terms).toMatchObject({ version: "draft-2026-01-01", current: false });
    expect(of(monthly.id).renewal).toMatchObject({ interval: "month", source: "worked_out", noticeDueAt: null });
    expect(new Date(of(monthly.id).renewal.at as string).getTime()).toBeGreaterThan(Date.now());
    expect(of(stripe.id).terms).toMatchObject({ version: CURRENT_TERMS_VERSION, current: true });
    expect(of(stripe.id).renewal).toMatchObject({ source: "stripe", at: stripe.renewsAt!.toISOString() });
    expect(of(yearly.id).renewal).toMatchObject({ interval: "year", source: "worked_out", notices: [{ renewsOn: expect.any(String) }] });
    expect(of(yearly.id).renewal.noticeDueAt).not.toBeNull();
    expect(of(ending.id).renewal).toMatchObject({ at: null, endsAt: ending.cancelEffectiveAt!.toISOString() });
  });

  it("keeps the renewal date Stripe gives, never moving it back from an older invoice", async () => {
    const e = await makeEngineer();
    const plan = await makePlan(e.id, (await makeCustomer(e.id)).id, { stripeSubscriptionId: "sub_r1" });
    const line = (end: Date) => ({ lines: { data: [{ period: { start: Math.floor(daysAgo(30).getTime() / 1000), end: Math.floor(end.getTime() / 1000) } }] } }) as unknown as Stripe.Invoice;
    const later = new Date(Math.floor(inDays(30).getTime() / 1000) * 1000);
    await recordRenewalFromInvoice(plan.id, line(later));
    await recordRenewalFromInvoice(plan.id, line(inDays(1)));
    expect((await prisma.plan.findUniqueOrThrow({ where: { id: plan.id } })).renewsAt).toEqual(later);

    const trialEnd = Math.floor(inDays(12).getTime() / 1000);
    await syncRenewalFromStripe({ id: "sub_r1", status: "trialing", trial_end: trialEnd, items: { data: [] } } as unknown as Stripe.Subscription);
    expect((await prisma.plan.findUniqueOrThrow({ where: { id: plan.id } })).renewsAt).toEqual(new Date(trialEnd * 1000));
    await syncRenewalFromStripe({ id: "sub_r1", status: "canceled", items: { data: [] } } as unknown as Stripe.Subscription);
    expect((await prisma.plan.findUniqueOrThrow({ where: { id: plan.id } })).renewsAt).toEqual(new Date(trialEnd * 1000));
  });
});

describe("the reviews page", () => {
  let tokens = 0;
  const review = (engineerId: string, data: Record<string, unknown>) =>
    prisma.rating.create({ data: { engineerId, requestToken: `rv-${++tokens}`, source: "offer", customerName: "Pat K.", ratedAt: daysAgo(5), ...data } });

  async function reviews() {
    const e = await makeEngineer({ tradingName: "Ash Gas" });
    const fine = await review(e.id, { stars: 5, comment: "Lovely job" });
    const reported = await review(e.id, { stars: 1, comment: "Rude words here", reportedAt: daysAgo(1), reportReason: "Swears at me", reportedBy: "engineer", reportedByName: "Ash Gas" });
    const gone = await review(e.id, { stars: 2, removedAt: daysAgo(2), removedReason: "Abuse" });
    await review(e.id, { stars: null, ratedAt: null });
    return { e, fine, reported, gone };
  }

  it("lists reported reviews first, with counts for every tab and search", async () => {
    const { reported, fine, gone } = await reviews();
    const res = await call(reviewsRoute);
    expect(res.status).toBe(200);
    expect(res.body.counts).toEqual({ reported: 1, held: 0, removed: 1, all: 3 });
    expect(res.body.items).toEqual([expect.objectContaining({ id: reported.id, state: "reported", report: expect.objectContaining({ reason: "Swears at me", by: "engineer" }), engineer: expect.objectContaining({ business: "Ash Gas" }) })]);
    expect((await call(reviewsRoute, { query: { tab: "removed" } })).body.items.map((r: { id: string }) => r.id)).toEqual([gone.id]);
    expect((await call(reviewsRoute, { query: { tab: "all", q: "lovely" } })).body.items.map((r: { id: string }) => r.id)).toEqual([fine.id]);
    expect((await call(reviewsRoute, { as: withPermissions("customers:read") })).status).toBe(403);
  });

  it("holds a review off the public page until it's kept or removed", async () => {
    const { e, fine, reported } = await reviews();
    const before = await ratingSummary(e.id);
    const held = await call(holdRoute, { params: { ratingId: fine.id }, body: { reason: "Checking it's a real customer" } });
    expect(held.status).toBe(200);
    expect(held.body).toMatchObject({ state: "held", held: { reason: "Checking it's a real customer", by: "Test Super" }, report: { by: "admin" } });
    expect((await ratingSummary(e.id)).count).toBe(before.count - 1);
    expect((await publicRatings(e.id)).map((r) => r.id)).not.toContain(fine.id);
    expect((await call(engineerReviews, { params: { engineerId: e.id } })).body.summary).toMatchObject({ published: 1, held: 1, removed: 1 });
    expect((await call(holdRoute, { params: { ratingId: fine.id }, body: { reason: "Again" } })).status).toBe(409);

    const kept = await call(keepRoute, { params: { ratingId: fine.id }, body: { reason: "Real customer, checked the job" } });
    expect(kept.status).toBe(200);
    expect(kept.body).toMatchObject({ state: "published", held: null, reviewed: { by: "Test Super" } });
    expect((await ratingSummary(e.id)).count).toBe(before.count);
    expect((await call(keepRoute, { params: { ratingId: fine.id }, body: { reason: "Nothing to keep" } })).status).toBe(409);

    const removed = await call(removeRoute, { params: { ratingId: reported.id }, body: { reason: "Abusive language about the engineer" } });
    expect(removed.status).toBe(200);
    expect(removed.body).toMatchObject({ state: "removed", removed: { reason: "Abusive language about the engineer" } });
    expect((await call(removeRoute, { params: { ratingId: reported.id }, body: { reason: "Again please" } })).status).toBe(409);
    const names = (await prisma.event.findMany({ where: { name: { startsWith: "review_" } }, orderBy: { ts: "asc" } })).map((ev) => ev.name);
    expect(names).toEqual(["review_held", "review_kept", "review_reported"]);
  });

  it("flags a published review for a second look, and refuses what it can't do", async () => {
    const { fine, reported, gone } = await reviews();
    const flagged = await call(flagRoute, { params: { ratingId: fine.id }, body: { reason: "Looks copied from another site" } });
    expect(flagged.body).toMatchObject({ state: "reported", report: { by: "admin", byName: "Test Super" } });
    expect((await call(flagRoute, { params: { ratingId: reported.id }, body: { reason: "Already reported" } })).status).toBe(409);
    expect((await call(flagRoute, { params: { ratingId: gone.id }, body: { reason: "Already removed" } })).status).toBe(409);
    expect((await call(flagRoute, { params: { ratingId: "cm000000000000000000000000" }, body: { reason: "Not there" } })).status).toBe(404);
    expect((await call(holdRoute, { params: { ratingId: fine.id }, body: { reason: "" } })).status).toBe(400);
    const support = withPermissions("reviews:read");
    expect((await call(holdRoute, { params: { ratingId: fine.id }, body: { reason: "Support can't" }, as: support })).status).toBe(403);
    expect((await call(removeRoute, { params: { ratingId: fine.id }, body: { reason: "Moderators remove only with reviews:report" }, as: withPermissions("reviews:read", "reviews:moderate") })).status).toBe(403);
  });

  it("takes an engineer's report into the reported tab, once", async () => {
    const { e, fine } = await reviews();
    expect(await reportRating(e.id, fine.id, "short")).toMatchObject({ ok: false, status: 400 });
    expect(await reportRating(e.id, fine.id, "This customer never had a job with us")).toEqual({ ok: true });
    expect(await reportRating(e.id, fine.id, "This customer never had a job with us")).toMatchObject({ ok: false, status: 409 });
    const other = await makeEngineer();
    expect(await reportRating(other.id, fine.id, "Not my review to report at all")).toMatchObject({ ok: false, status: 404 });
    const tab = (await call(reviewsRoute)).body;
    expect(tab.counts.reported).toBe(2);
    expect(tab.items.find((r: { id: string }) => r.id === fine.id)).toMatchObject({ report: { by: "engineer", byName: "Ash Gas", reason: "This customer never had a job with us" } });
  });
});

describe("referrals and payouts", () => {
  it("lists who referred whom, what they earned and what's still owed, without test data", async () => {
    const referrer = await makeEngineer({ tradingName: "Ash Gas", referralCode: "ASH25", stripePayoutsEnabled: false });
    const invitee = await makeEngineer({ tradingName: "Birch Heating", referrerId: referrer.id, gasSafeVerifiedAt: daysAgo(30) });
    await makeEngineer({ referrerId: referrer.id });
    const tester = await makeEngineer({ referrerId: referrer.id });
    await prisma.adminTestMark.create({ data: { subjectType: "engineer", subjectId: tester.id, adminId: "a", adminName: "A" } });
    await prisma.referralEarning.createMany({
      data: [
        { referrerId: referrer.id, inviteeId: invitee.id, invoiceId: "in_1", feePence: 400, ratePercent: 25, amountPence: 100, transferId: "tr_1", createdAt: daysAgo(20) },
        { referrerId: referrer.id, inviteeId: invitee.id, invoiceId: "in_2", feePence: 400, ratePercent: 25, amountPence: 100, createdAt: daysAgo(1) },
        { referrerId: referrer.id, inviteeId: tester.id, invoiceId: "in_3", feePence: 4000, ratePercent: 25, amountPence: 1000, createdAt: daysAgo(1) },
      ],
    });
    const list = (await call(referrersRoute)).body;
    expect(list.items).toEqual([expect.objectContaining({ id: referrer.id, business: "Ash Gas", code: "ASH25", referred: 2, referredLive: 1, earnedPence: 200, paidPence: 100, owedPence: 100, payoutsEnabled: false })]);
    expect(list.totals).toEqual({ referrers: 1, referred: 2, earnedPence: 200, paidPence: 100, owedPence: 100 });
    expect(list.rules).toMatchObject({ firstYearPercent: 25 });
    expect((await call(referrersRoute, { query: { q: "ash25" } })).body.total).toBe(1);
    expect((await call(referrersRoute, { query: { q: "nobody" } })).body.total).toBe(0);

    const owed = (await call(payoutsRoute, { query: { status: "owed" } })).body;
    expect(owed.items).toEqual([expect.objectContaining({ invoiceId: "in_2", status: "owed", owedBecause: "payouts_off", invitee: { id: invitee.id, business: "Birch Heating" } })]);
    expect((await call(payoutsRoute)).body.total).toBe(2);
    expect((await call(payoutsRoute, { as: withPermissions("engineers:read") })).status).toBe(403);
  });
});

describe("letters with no batch uploaded", () => {
  it("lists a batch recorded without codes, and counts engineers who answered Letter without a code", async () => {
    await prisma.letterBatch.create({ data: { name: "2026-12-A", area: "Holmfirth", postedOn: daysAgo(3), letters: 200 } });
    await makeEngineer({ attribution: { heardVia: "letter" } });
    const staffOwner = await makeEngineer({ attribution: { heardVia: "online" } });
    await makeEngineer({ attribution: { heardVia: "letter" }, ownerId: staffOwner.id });
    const coded = await makeEngineer({ attribution: { heardVia: "letter" } });
    await prisma.claimCode.create({ data: { code: "SMITH-ZZZZ", firstName: "A", businessName: "B", letterBatch: "2026-11-A", variantCell: "A", redeemedByEngineerId: coded.id } });
    const body = (await call(batchesRoute)).body;
    expect(body.letterAnswersWithoutCode).toBe(1);
    expect(body.items.find((b: { name: string }) => b.name === "2026-12-A")).toMatchObject({ codes: 0, planned: 200, area: "Holmfirth" });
  });
});
