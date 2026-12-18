import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type Stripe from "stripe";
import { prisma } from "@/lib/db";
import type { Prisma } from "@/lib/generated/prisma/client";
import { GET as inboxRoute } from "@/app/api/admin/v1/inbox/route";
import { POST as resolveRoute } from "@/app/api/admin/v1/inbox/resolve/route";
import { GET as noticesRoute } from "@/app/api/admin/v1/customers/[customerId]/notices/route";
import { GET as payoutsRoute } from "@/app/api/admin/v1/referrals/payouts/route";
import { GET as moneyRoute } from "@/app/api/admin/v1/dashboard/money/route";
import { GET as reasonsRoute } from "@/app/api/admin/v1/content/reasons/route";
import { POST as giveRoute } from "@/app/api/admin/v1/towns/[slug]/spots/route";
import { PUT as addressesRoute } from "@/app/api/admin/v1/engineers/[engineerId]/addresses/route";
import { requestCancel, undoCancellation } from "@/lib/cancel-plan";
import { syncRenewalFromStripe } from "@/lib/plan-billing";
import { sendSms } from "@/lib/sms";
import { syncTownSpots } from "@/lib/founding";
import { call, resetDb } from "./helpers";
import { makeCustomer, makeEngineer, makePlan, payInvoice } from "./factories";

const fake = vi.hoisted(() => ({
  notify: [] as string[],
  stripe: {
    subscriptions: { retrieve: vi.fn(), cancel: vi.fn(), update: vi.fn() },
    invoices: { list: vi.fn() },
    invoicePayments: { list: vi.fn() },
    paymentIntents: { retrieve: vi.fn() },
    refunds: { create: vi.fn() },
    transfers: { createReversal: vi.fn() },
  },
}));

vi.mock("@/lib/stripe", async (original) => ({ ...(await original<typeof import("@/lib/stripe")>()), getStripe: () => fake.stripe }));
vi.mock("@/lib/sms", async (original) => ({
  ...(await original<typeof import("@/lib/sms")>()),
  notifyEngineer: vi.fn(async (_id: string, body: string) => {
    fake.notify.push(body);
    return true;
  }),
}));
vi.mock("@/lib/push", () => ({ sendPushNotification: vi.fn(async () => undefined) }));

const DAY = 86_400_000;
const daysAgo = (n: number) => new Date(Date.now() - n * DAY);
const inDays = (n: number) => new Date(Date.now() + n * DAY);
const unix = (d: Date) => Math.floor(d.getTime() / 1000);

function paidSubscription(id = "sub_cool", amountPence = 13200) {
  const s = fake.stripe;
  s.subscriptions.retrieve.mockImplementation(async (sid: string) => ({ id: sid, status: "active", cancel_at_period_end: false, cancel_at: null, items: { data: [{ current_period_start: unix(daysAgo(9)), current_period_end: unix(inDays(356)) }] } }));
  s.subscriptions.cancel.mockResolvedValue({ id, status: "canceled" });
  s.invoices.list.mockResolvedValue({ data: [{ id: "in_cool", amount_paid: amountPence }] });
  s.invoicePayments.list.mockResolvedValue({ data: [{ status: "paid", payment: { payment_intent: "pi_cool" } }] });
  s.paymentIntents.retrieve.mockResolvedValue({ latest_charge: { amount_refunded: 0 } });
}

beforeEach(async () => {
  await resetDb();
  fake.notify.length = 0;
  for (const group of Object.values(fake.stripe)) for (const fn of Object.values(group)) fn.mockReset();
  vi.stubEnv("RESEND_API_KEY", "");
  vi.stubEnv("TWILIO_ACCOUNT_SID", "");
  vi.stubEnv("TWILIO_AUTH_TOKEN", "");
  vi.stubEnv("TWILIO_API_KEY_SID", "");
});
afterEach(() => vi.unstubAllEnvs());

describe("B-01: safety complaints in a busy inbox", () => {
  it("keeps the safety complaint at the top and pages the rest", async () => {
    const e = await makeEngineer({ gasSafeVerifiedAt: daysAgo(90) });
    const c = await makeCustomer(e.id);
    const plan = await makePlan(e.id, c.id, { activatedAt: daysAgo(60) });
    const safety = await prisma.event.create({ data: { name: "safety_complaint", actorType: "CUSTOMER", actorId: c.id, ts: daysAgo(10), meta: { planId: plan.id, customerId: c.id, reason: "Smelt gas" } } });
    await prisma.event.createMany({
      data: Array.from({ length: 55 }, (_, i) => ({ name: "problem_reported", actorType: "CUSTOMER" as const, actorId: c.id, ts: new Date(Date.now() - (i + 1) * 60_000), meta: { planId: plan.id, message: `Report ${i}` } })),
    });

    const first = (await call(inboxRoute)).body.reports;
    expect(first).toMatchObject({ total: 56, urgent: 1, page: 1, pageCount: 2, size: 50 });
    expect(first.items).toHaveLength(50);
    expect(first.items[0]).toMatchObject({ key: `report:${safety.id}`, kind: "safety_complaint" });

    const second = (await call(inboxRoute, { query: { reports: "2" } })).body.reports;
    expect(second).toMatchObject({ total: 56, page: 2 });
    expect(second.items).toHaveLength(6);
    expect((await call(inboxRoute, { query: { reports: "9" } })).body.reports.page).toBe(2);
    expect((await call(inboxRoute, { query: { reports: "abc" } })).status).toBe(400);
  });

  it("finds a waiting report however many were handled before it", async () => {
    const e = await makeEngineer({ gasSafeVerifiedAt: daysAgo(90) });
    const c = await makeCustomer(e.id);
    const plan = await makePlan(e.id, c.id, { activatedAt: daysAgo(60) });
    const waiting = await prisma.event.create({ data: { name: "safety_complaint", actorType: "CUSTOMER", actorId: c.id, ts: daysAgo(20), meta: { planId: plan.id, customerId: c.id, reason: "Old safety complaint" } } });
    const handled = await prisma.event.create({ data: { name: "safety_complaint", actorType: "CUSTOMER", actorId: c.id, ts: daysAgo(1), meta: { planId: plan.id, customerId: c.id, reason: "Handled" } } });
    expect((await call(resolveRoute, { body: { key: `report:${handled.id}` } })).status).toBe(200);
    const reports = (await call(inboxRoute)).body.reports;
    expect(reports.items.map((i: { key: string }) => i.key)).toEqual([`report:${waiting.id}`]);
    expect(reports.total).toBe(1);
  });
});

describe("B-02 and B-15: a cooling-off cancellation when the refund fails", () => {
  it("cancels anyway, records the failure and puts it in Needs action", async () => {
    paidSubscription();
    fake.stripe.refunds.create.mockRejectedValue(new Error("Refund declined by the bank"));
    const e = await makeEngineer({ tradingName: "Ash Gas" });
    const c = await makeCustomer(e.id, { email: "sarah@example.com" });
    const plan = await makePlan(e.id, c.id, { billingInterval: "year", priceMonthlyPence: 1200, activatedAt: daysAgo(9), coolingOffEndsAt: inDays(5), stripeSubscriptionId: "sub_cool", mandateStatus: "active" });

    const result = await requestCancel(plan.id, { source: "customer", reason: "moving" });
    expect(result).toMatchObject({ ok: true, endedNow: true });
    expect((await prisma.plan.findUniqueOrThrow({ where: { id: plan.id } })).status).toBe("CANCELLED");
    expect(fake.stripe.subscriptions.cancel).toHaveBeenCalledWith("sub_cool");

    const failed = await prisma.event.findFirstOrThrow({ where: { name: "cooling_off_refund_failed" } });
    expect(failed.meta).toMatchObject({ planId: plan.id, customerId: c.id, amountPence: 13200, invoiceId: "in_cool", error: "Refund declined by the bank" });
    expect(await prisma.event.count({ where: { name: "cooling_off_refund" } })).toBe(0);

    const email = await prisma.outboundEmail.findFirstOrThrow({ where: { customerId: c.id, kind: "cancellation_confirmed" } });
    expect(email.body).toContain("£132 you paid will be refunded in full");

    const payments = (await call(inboxRoute)).body.payments;
    const item = payments.items.find((i: { kind: string }) => i.kind === "refund_failed");
    expect(item).toMatchObject({ key: `refund:${failed.id}`, title: "Cooling-off refund failed: refund by hand", amountPence: 13200, urgent: true, customer: { id: c.id } });

    const notices = (await call(noticesRoute, { params: { customerId: c.id }, query: { size: "100" } })).body.items as { type: string; status: string; detail: string | null }[];
    expect(notices.find((n) => n.type === "cooling_off_refund_failed")).toMatchObject({ status: "failed", detail: "£132 not refunded: to be refunded by hand" });
    expect(notices.find((n) => n.type === "cancellation_end_date_confirmed")?.detail).toContain("The cooling-off refund failed");

    expect((await call(resolveRoute, { body: { key: item.key, note: "Refunded by hand in Stripe" } })).status).toBe(200);
    expect((await call(inboxRoute)).body.payments.items.some((i: { kind: string }) => i.kind === "refund_failed")).toBe(false);
  });

  it("records a cancellation that didn't go through once, and the retry adds no second request", async () => {
    paidSubscription();
    fake.stripe.refunds.create.mockResolvedValue({ id: "re_1" });
    fake.stripe.subscriptions.retrieve.mockRejectedValueOnce(new Error("Stripe is down"));
    const e = await makeEngineer();
    const c = await makeCustomer(e.id);
    const plan = await makePlan(e.id, c.id, { activatedAt: daysAgo(3), coolingOffEndsAt: inDays(11), stripeSubscriptionId: "sub_cool", mandateStatus: "active" });

    expect(await requestCancel(plan.id, { source: "customer", reason: "moving" })).toMatchObject({ ok: false, status: 502 });
    const inbox = (await call(inboxRoute)).body.payments.items;
    expect(inbox.find((i: { kind: string }) => i.kind === "cancellation_failed")).toMatchObject({ title: "Cancellation didn't go through", customer: { id: c.id } });

    expect(await requestCancel(plan.id, { source: "customer", reason: "moving" })).toMatchObject({ ok: true, endedNow: true });
    expect(await prisma.event.count({ where: { name: "cancellation_request_received" } })).toBe(1);
    expect((await call(inboxRoute)).body.payments.items.some((i: { kind: string }) => i.kind === "cancellation_failed")).toBe(false);
    const types = ((await call(noticesRoute, { params: { customerId: c.id }, query: { size: "100" } })).body.items as { type: string }[]).map((n) => n.type);
    expect(types).toContain("cancellation_failed");
    expect(types).toContain("cooling_off_refund");
  });
});

describe("B-14: referral commission on a refunded payment", () => {
  async function referred() {
    const referrer = await makeEngineer({ tradingName: "Referrer Gas", stripeAccountId: "acct_ref", stripePayoutsEnabled: true });
    const invitee = await makeEngineer({ tradingName: "Invitee Gas", referrerId: referrer.id });
    const c = await makeCustomer(invitee.id);
    const plan = await makePlan(invitee.id, c.id, { activatedAt: daysAgo(3), coolingOffEndsAt: inDays(11), stripeSubscriptionId: "sub_cool", mandateStatus: "active" });
    return { referrer, invitee, plan };
  }

  it("cancels commission not yet sent when the payment is refunded in cooling-off", async () => {
    paidSubscription("sub_cool", 2000);
    fake.stripe.refunds.create.mockResolvedValue({ id: "re_1" });
    const { referrer, invitee, plan } = await referred();
    await prisma.referralEarning.create({ data: { referrerId: referrer.id, inviteeId: invitee.id, invoiceId: "in_cool", feePence: 400, ratePercent: 25, amountPence: 100 } });

    expect(await requestCancel(plan.id, { source: "customer", reason: "moving" })).toMatchObject({ ok: true });
    expect(await prisma.referralEarning.findUniqueOrThrow({ where: { invoiceId: "in_cool" } })).toMatchObject({ amountPence: 0, reversedPence: 100, reversalId: null, reversedReason: "cooling_off_refund" });
    expect(fake.stripe.transfers.createReversal).not.toHaveBeenCalled();
    const row = (await call(payoutsRoute, { query: { status: "reversed" } })).body.items[0];
    expect(row).toMatchObject({ status: "reversed", amountPence: 0, owedBecause: null, reversed: { amountPence: 100, takenBack: false } });
    expect((await call(payoutsRoute, { query: { status: "owed" } })).body.total).toBe(0);
  });

  it("takes back commission already sent", async () => {
    paidSubscription("sub_cool", 2000);
    fake.stripe.refunds.create.mockResolvedValue({ id: "re_1" });
    fake.stripe.transfers.createReversal.mockResolvedValue({ id: "trr_1" });
    const { referrer, invitee, plan } = await referred();
    await prisma.referralEarning.create({ data: { referrerId: referrer.id, inviteeId: invitee.id, invoiceId: "in_cool", feePence: 400, ratePercent: 25, amountPence: 100, transferId: "tr_1" } });

    await requestCancel(plan.id, { source: "customer", reason: "moving" });
    expect(fake.stripe.transfers.createReversal).toHaveBeenCalledWith("tr_1", expect.objectContaining({ amount: 100 }), { idempotencyKey: "referral-reverse-in_cool" });
    expect(await prisma.referralEarning.findUniqueOrThrow({ where: { invoiceId: "in_cool" } })).toMatchObject({ amountPence: 0, reversalId: "trr_1" });
    expect((await call(payoutsRoute, { query: { status: "reversed" } })).body.items[0].reversed).toMatchObject({ takenBack: true });
  });
});

describe("B-08: cancel, undo, cancel again", () => {
  it("logs the undo between the two cancellations", async () => {
    const s = fake.stripe;
    let cancelling = false;
    s.subscriptions.retrieve.mockImplementation(async (id: string) => ({ id, status: "active", cancel_at_period_end: cancelling, cancel_at: null, items: { data: [{ current_period_start: unix(daysAgo(20)), current_period_end: unix(inDays(10)) }] } }));
    s.subscriptions.update.mockImplementation(async (id: string, params: { cancel_at_period_end?: boolean }) => {
      cancelling = Boolean(params.cancel_at_period_end);
      return { id, status: "active", cancel_at_period_end: cancelling, cancel_at: cancelling ? unix(inDays(10)) : null, items: { data: [{ current_period_start: unix(daysAgo(20)), current_period_end: unix(inDays(10)) }] } };
    });
    const e = await makeEngineer();
    const c = await makeCustomer(e.id);
    const plan = await makePlan(e.id, c.id, { activatedAt: daysAgo(50), coolingOffEndsAt: daysAgo(36), stripeSubscriptionId: "sub_m", mandateStatus: "active" });

    expect(await requestCancel(plan.id, { source: "customer", reason: "moving" })).toMatchObject({ ok: true, endedNow: false });
    expect(await undoCancellation(plan.id, "customer")).toEqual({ ok: true });
    expect(await requestCancel(plan.id, { source: "customer", reason: "too_expensive" })).toMatchObject({ ok: true });

    const items = ((await call(noticesRoute, { params: { customerId: c.id }, query: { size: "100" } })).body.items as { type: string; title: string; at: string }[])
      .filter((n) => ["cancellation_request_received", "plan_cancel_undone"].includes(n.type))
      .reverse()
      .map((n) => n.title);
    expect(items).toEqual(["Cancellation request received", "Cancellation undone", "Cancellation request received"]);
  });
});

describe("B-07: the notices log stays as it was written", () => {
  it("keeps a text in the log after the customer's number changes, and back", async () => {
    const e = await makeEngineer({ tradingName: "Ash Gas" });
    const c = await makeCustomer(e.id, { phone: "+447700900111" });
    const flushed = async (r: Awaited<ReturnType<typeof sendSms>>) => {
      const id = "id" in r ? r.id : "";
      expect((await prisma.outboundSms.findUniqueOrThrow({ where: { id } })).customerId).not.toBeNull();
      await prisma.outboundSms.updateMany({ where: { id, sentAt: null }, data: { status: "SENT", sentAt: new Date() } });
    };
    await flushed(await sendSms({ engineerId: e.id, to: c.phone, body: "Your service is due next month.", messageClass: "TRANSACTIONAL", cancelKey: `svc:${c.id}` }));
    const texts = async () => ((await call(noticesRoute, { params: { customerId: c.id }, query: { size: "100" } })).body.items as { type: string }[]).filter((n) => n.type === "text").length;
    expect(await texts()).toBe(1);
    await prisma.customer.update({ where: { id: c.id }, data: { phone: "+447700900222" } });
    expect(await texts()).toBe(1);
    await prisma.customer.update({ where: { id: c.id }, data: { phone: "+447700900111" } });
    expect(await texts()).toBe(1);

    const other = await makeCustomer(e.id, { phone: "+447700900333" });
    await flushed(await sendSms({ engineerId: e.id, to: other.phone, body: "Someone else's text.", messageClass: "TRANSACTIONAL" }));
    await prisma.customer.update({ where: { id: other.id }, data: { phone: "+447700900444" } });
    await prisma.customer.update({ where: { id: c.id }, data: { phone: "+447700900333" } });
    expect(await texts()).toBe(1);
  });
});

describe("B-10: Stripe messages that arrive late", () => {
  it("never moves the renewal back for an older subscription message", async () => {
    const e = await makeEngineer();
    const stored = new Date(unix(inDays(30)) * 1000);
    const plan = await makePlan(e.id, (await makeCustomer(e.id)).id, { stripeSubscriptionId: "sub_late", renewsAt: stored });
    const renewsAt = async () => (await prisma.plan.findUniqueOrThrow({ where: { id: plan.id } })).renewsAt;
    const newer = unix(new Date());
    await prisma.stripeWebhookEvent.create({ data: { id: "evt_newer", type: "invoice.paid", payload: { created: newer, data: { object: { id: "in_new", parent: { subscription_details: { subscription: "sub_late" } } } } } } });
    const sub = (end: Date) => ({ id: "sub_late", status: "active", items: { data: [{ current_period_start: unix(daysAgo(30)), current_period_end: unix(end) }] } }) as unknown as Stripe.Subscription;

    await syncRenewalFromStripe(sub(inDays(2)), newer - 600);
    expect(await renewsAt()).toEqual(stored);

    await syncRenewalFromStripe(sub(daysAgo(1)));
    expect(await renewsAt()).toEqual(stored);

    const later = new Date(unix(inDays(60)) * 1000);
    await syncRenewalFromStripe(sub(later), newer + 600);
    expect(await renewsAt()).toEqual(later);
  });
});

describe("B-05: money after refunds and claims", () => {
  it("takes cooling-off and yearly refunds and claims off what was collected", async () => {
    const e = await makeEngineer();
    const c = await makeCustomer(e.id);
    const plan = await makePlan(e.id, c.id, { activatedAt: daysAgo(10) });
    await payInvoice(plan.id, daysAgo(3), 3100);
    await payInvoice(plan.id, daysAgo(3), 13200);
    await prisma.event.create({ data: { name: "cooling_off_refund", actorType: "SYSTEM", ts: daysAgo(2), meta: { planId: plan.id, amountPence: 3100, invoiceId: "in_paid_1" } } });
    await prisma.event.create({ data: { name: "yearly_refund", actorType: "SYSTEM", ts: daysAgo(1), meta: { planId: plan.id, amountPence: 7700, unusedMonths: 7, paidPence: 13200, feeKept: true } } });
    await prisma.planDispute.create({ data: { stripeDisputeId: "dp_1", chargeId: "ch_1", planId: plan.id, engineerId: e.id, amountPence: 1000, status: "lost" } });
    await prisma.planDispute.create({ data: { stripeDisputeId: "dp_2", chargeId: "ch_2", planId: plan.id, engineerId: e.id, amountPence: 500, status: "won" } });

    const res = await call(moneyRoute, { query: { from: daysAgo(7).toISOString(), to: new Date(Date.now() + 3_600_000).toISOString() } });
    expect(res.body.period).toEqual({ count: 2, grossPence: 16300, refundedPence: 10800, claimedPence: 1000, netPence: 4500, feePence: 620 + 2640 - 620, engineersPence: 4500 - 2640 });
  });
});

describe("B-03, B-19 and B-20: top spots", () => {
  let codes = 0;
  async function founder(townSlug: string, completedDaysAgo: number, data: Partial<Prisma.EngineerUncheckedCreateInput> = {}) {
    const e = await makeEngineer({ town: "Leeds", townSlug, gasSafeVerifiedAt: daysAgo(100), stripeChargesEnabled: true, accountCompletedAt: daysAgo(completedDaysAgo), profilePublishedAt: daysAgo(90), ...data });
    await prisma.planTier.create({ data: { engineerId: e.id, name: "Care", priceMonthlyPence: 1500, sortOrder: 1, status: "LIVE" } });
    codes += 1;
    await prisma.claimCode.create({ data: { code: `QA-${30000 + codes}`, firstName: "Dave", businessName: e.tradingName!, letterBatch: "B1", variantCell: "A", redeemedByEngineerId: e.id, redeemedAt: daysAgo(100), claimedAt: daysAgo(100), createdAt: daysAgo(101) } });
    return e;
  }

  it("never fills a town past 3 or gives anyone two, however many page views land at once", async () => {
    await prisma.townPage.create({ data: { slug: "leeds", name: "Leeds" } });
    for (let i = 0; i < 6; i++) await founder("leeds", 30 - i);
    await Promise.all(Array.from({ length: 8 }, () => syncTownSpots("leeds")));
    const open = await prisma.topSpot.findMany({ where: { townSlug: "leeds", releasedAt: null } });
    expect(open).toHaveLength(3);
    expect(new Set(open.map((s) => s.engineerId)).size).toBe(3);
    expect(await prisma.event.count({ where: { name: "top_spot_awarded" } })).toBe(3);
  });

  it("an admin's give and the automatic award at once still stop at 3", async () => {
    await prisma.townPage.create({ data: { slug: "leeds", name: "Leeds" } });
    for (let i = 0; i < 3; i++) await founder("leeds", 30 - i);
    const extra = await makeEngineer({ town: "Leeds", townSlug: "leeds" });
    const [, given] = await Promise.all([syncTownSpots("leeds"), call(giveRoute, { params: { slug: "leeds" }, body: { engineerId: extra.id, reason: "Out of turn for testing" } })]);
    expect([200, 409]).toContain(given.status);
    expect(await prisma.topSpot.count({ where: { townSlug: "leeds", releasedAt: null } })).toBe(3);
  });

  it("releases a second spot held by the same engineer", async () => {
    await prisma.townPage.create({ data: { slug: "leeds", name: "Leeds" } });
    const a = await founder("leeds", 30);
    await makePlan(a.id, (await makeCustomer(a.id)).id);
    await prisma.topSpot.create({ data: { townSlug: "leeds", engineerId: a.id, heldFrom: daysAgo(20) } });
    const second = await prisma.topSpot.create({ data: { townSlug: "leeds", engineerId: a.id, heldFrom: daysAgo(19) } });
    await syncTownSpots("leeds");
    expect(await prisma.topSpot.findUniqueOrThrow({ where: { id: second.id } })).toMatchObject({ releaseReason: "duplicate" });
    expect(await prisma.topSpot.count({ where: { engineerId: a.id, releasedAt: null } })).toBe(1);
  });

  it("says a spot was released, not passed on, when nobody is next", async () => {
    await prisma.townPage.create({ data: { slug: "bradford", name: "Bradford" } });
    const a = await founder("bradford", 70, { town: "Bradford" });
    await prisma.topSpot.create({ data: { townSlug: "bradford", engineerId: a.id, heldFrom: daysAgo(61) } });
    await syncTownSpots("bradford");
    expect(fake.notify.join("\n")).toContain("Your top spot in Bradford has been released");
    expect(fake.notify.join("\n")).not.toContain("passed to the next Founding Member");
  });

  it("releases the old town's spot as soon as the trading address moves", async () => {
    await prisma.townPage.create({ data: { slug: "bradford", name: "Bradford" } });
    const a = await founder("bradford", 30, { town: "Bradford" });
    await makePlan(a.id, (await makeCustomer(a.id)).id);
    const spot = await prisma.topSpot.create({ data: { townSlug: "bradford", engineerId: a.id, heldFrom: daysAgo(20) } });
    const res = await call(addressesRoute, { method: "PUT", params: { engineerId: a.id }, body: { trading: { lines: ["1 High Street"], town: "Halifax", postcode: "HX1 1AA" }, correspondence: "same" } });
    expect(res.status).toBe(200);
    expect(await prisma.topSpot.findUniqueOrThrow({ where: { id: spot.id } })).toMatchObject({ releaseReason: "left_town" });
  });

  it("refuses a top spot change with a reason under 10 characters (B-25)", async () => {
    await prisma.townPage.create({ data: { slug: "leeds", name: "Leeds" } });
    const extra = await makeEngineer({ town: "Leeds", townSlug: "leeds" });
    const res = await call(giveRoute, { params: { slug: "leeds" }, body: { engineerId: extra.id, reason: "short" } });
    expect(res.status).toBe(400);
    expect(await prisma.topSpot.count()).toBe(0);
  });
});

describe("B-21: the admin's reason list shows what installers see", () => {
  it("shows the shipped label in place of a stored one the app would replace", async () => {
    await prisma.visitReasonContent.create({ data: { reason: "breakdown", variant: "A", label: "Breakdowns and repairs", headline: "Fixed fast", worries: [], messages: [], benefitOrder: [], weight: 1, sortOrder: 0, followUp2d: "Hi {first}", followUp7d: "Hi {first}" } });
    const list = (await call(reasonsRoute)).body.items as { reason: string; label: string }[];
    expect(list.find((r) => r.reason === "breakdown")?.label).toBe("Repair");
  });
});
