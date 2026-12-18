import { prisma } from "@/lib/db";
import { Prisma } from "@/lib/generated/prisma/client";
import { computeApplicationFeePence } from "@/lib/stripe";
import { bounded } from "@/lib/admin-api/db";
import { cancelRatePercent } from "@/lib/admin-metrics";

// The admin's numbers, each defined once. Every count and status the admin
// app shows (dashboard cards, the funnel, lists, record pages) comes from
// here, over the same range and with the same filter, so one question always
// gets one answer:
//
// - Real: engineers are business owners (not staff) whose account still
//   exists; anything tied to an engineer or customer marked as test data
//   (AdminTestMark), or to a deleted engineer, is left out everywhere.
// - An offer is a plan an engineer sent (an `offer_sent` event). It's
//   delivered once the customer opens the link, or when the network says the
//   text arrived (Twilio's receipt, kept on the OutboundSms row the event
//   names). It failed when Twilio refused the text, texts weren't set up, or
//   the network couldn't deliver it. A text still waiting for its receipt is
//   "not confirmed", as is a WhatsApp offer, which the engineer shares from
//   their own phone, until the link is opened. Texts sent before receipts
//   were kept (no OutboundSms named) count as delivered, as agreed before.
// - A payment is a paid Stripe invoice for more than £0 (the £0 cooling-off
//   trial invoice "pays" before any mandate exists), on a real plan.
//
// Ranges are instants: [from, to).

export type Range = { from: Date; to: Date };

export const ACTIVE_WINDOW_DAYS = 7;

/**
 * Hide £0 invoices from a customer's payment history. They're Stripe's
 * cooling-off trial invoices; once the trial set-up changes, set this to false.
 * They never count as a payment either way.
 */
export const HIDE_ZERO_INVOICES = false;

const DAY_MS = 86_400_000;

// --- Test data ------------------------------------------------------------------

export type TestMarks = { engineers: string[]; customers: string[] };

/** Everyone marked as test data. A short list, loaded once per answer. */
export async function testMarks(): Promise<TestMarks> {
  const rows = await prisma.adminTestMark.findMany({ select: { subjectType: true, subjectId: true } });
  return {
    engineers: rows.filter((r) => r.subjectType === "engineer").map((r) => r.subjectId),
    customers: rows.filter((r) => r.subjectType === "customer").map((r) => r.subjectId),
  };
}

/** Engineers who count: owners, account not deleted, not test data. */
export const realEngineerWhere = (marks: TestMarks) =>
  ({ ownerId: null, deletedAt: null, id: { notIn: marks.engineers } }) satisfies Prisma.EngineerWhereInput;

/** Plans that count: their engineer's and customer's. */
export const realPlanWhere = (marks: TestMarks) =>
  ({ engineer: { deletedAt: null }, engineerId: { notIn: marks.engineers }, customerId: { notIn: marks.customers } }) satisfies Prisma.PlanWhereInput;

/** The same, for raw SQL over a "Plan" row aliased `p` joined to its "Engineer" `e`. */
const realPlanSql = (marks: TestMarks) =>
  Prisma.sql`e."deletedAt" IS NULL AND NOT (p."engineerId" = ANY(${marks.engineers}::text[])) AND NOT (p."customerId" = ANY(${marks.customers}::text[]))`;

// --- Payments -------------------------------------------------------------------

export type Payment = { invoiceId: string; amountPence: number; feePence: number; paidAt: Date; planId: string; engineerId: string; customerId: string };

type PaymentRow = { invoiceId: string; amount: bigint; fee: bigint | null; paidAt: Date; planId: string; engineerId: string; customerId: string };

/**
 * Paid invoices over £0 on real plans, oldest first, from the events the
 * Stripe webhook stores. An invoice belongs to the plan whose subscription it
 * bills (or, as the webhook falls back, the plan its subscription names). The
 * fee is the one Stripe took; where the webhook was too late to set it, the
 * app's own helper works it out the same way (20 %, rounded down).
 */
export async function payments(marks: TestMarks, opts: { from?: Date; to?: Date; engineerIds?: string[]; planIds?: string[] } = {}): Promise<Payment[]> {
  const rows = await bounded(prisma.$queryRaw<PaymentRow[]>`
    WITH inv AS (
      SELECT DISTINCT ON (COALESCE(o->>'id', ev.id))
        COALESCE(o->>'id', ev.id) AS "invoiceId",
        (o->>'amount_paid')::bigint AS amount,
        (o->>'application_fee_amount')::bigint AS fee,
        COALESCE(to_timestamp((o->'status_transitions'->>'paid_at')::bigint), ev."processedAt") AS "paidAt",
        COALESCE(o->'parent'->'subscription_details'->>'subscription', o->>'subscription') AS sub,
        o->'parent'->'subscription_details'->'metadata'->>'planId' AS "metaPlan"
      FROM (SELECT id, "processedAt", payload->'data'->'object' AS o FROM "StripeWebhookEvent" WHERE type = 'invoice.paid') ev
      ORDER BY COALESCE(o->>'id', ev.id), ev."processedAt"
    )
    SELECT inv."invoiceId", inv.amount, inv.fee, inv."paidAt", p.id AS "planId", p."engineerId", p."customerId"
    FROM inv
    JOIN LATERAL (SELECT id, "engineerId", "customerId" FROM "Plan" WHERE "stripeSubscriptionId" = inv.sub OR id = inv."metaPlan" LIMIT 1) p ON true
    JOIN "Engineer" e ON e.id = p."engineerId"
    WHERE inv.amount > 0 AND ${realPlanSql(marks)}
      ${opts.from ? Prisma.sql`AND inv."paidAt" >= ${opts.from}` : Prisma.empty}
      ${opts.to ? Prisma.sql`AND inv."paidAt" < ${opts.to}` : Prisma.empty}
      ${opts.engineerIds ? Prisma.sql`AND p."engineerId" = ANY(${opts.engineerIds}::text[])` : Prisma.empty}
      ${opts.planIds ? Prisma.sql`AND p.id = ANY(${opts.planIds}::text[])` : Prisma.empty}
    ORDER BY inv."paidAt"`);
  return rows.map((r) => {
    const amountPence = Number(r.amount);
    return {
      invoiceId: r.invoiceId,
      amountPence,
      feePence: r.fee === null ? computeApplicationFeePence(amountPence) : Number(r.fee),
      paidAt: r.paidAt,
      planId: r.planId,
      engineerId: r.engineerId,
      customerId: r.customerId,
    };
  });
}

export type Refund = { at: Date; planId: string; amountPence: number; feeRefundedPence: number };
export type Claim = { at: Date; planId: string | null; amountPence: number };

/**
 * Refunds made on real plans, from the refund events the app records when
 * Stripe takes them: a cooling-off refund gives TradeSura's fee back with
 * the payment; a yearly refund keeps it (terms 8.4.3, feeKept), or gave back
 * its share before that rule.
 */
export async function refunds(marks: TestMarks, opts: { from?: Date; to?: Date } = {}): Promise<Refund[]> {
  const events = await prisma.event.findMany({
    where: { name: { in: ["cooling_off_refund", "yearly_refund"] }, ts: { ...(opts.from ? { gte: opts.from } : {}), ...(opts.to ? { lt: opts.to } : {}) } },
    orderBy: { ts: "asc" },
    select: { name: true, ts: true, meta: true },
  });
  const metaOf = (m: unknown) => (m && typeof m === "object" ? (m as Record<string, unknown>) : {});
  const planIds = [...new Set(events.map((e) => metaOf(e.meta).planId).filter((v): v is string => typeof v === "string"))];
  const real = new Set(
    planIds.length ? (await prisma.plan.findMany({ where: { id: { in: planIds }, ...realPlanWhere(marks) }, select: { id: true } })).map((p) => p.id) : [],
  );
  const out: Refund[] = [];
  for (const e of events) {
    const m = metaOf(e.meta);
    const planId = typeof m.planId === "string" ? m.planId : null;
    const amount = typeof m.amountPence === "number" ? m.amountPence : 0;
    if (!planId || !real.has(planId) || amount <= 0) continue;
    const paid = typeof m.paidPence === "number" && m.paidPence > 0 ? m.paidPence : null;
    const feeRefundedPence =
      e.name === "cooling_off_refund"
        ? computeApplicationFeePence(amount)
        : m.feeKept
          ? 0
          : paid
            ? Math.round((computeApplicationFeePence(paid) * amount) / paid)
            : 0;
    out.push({ at: e.ts, planId, amountPence: amount, feeRefundedPence });
  }
  return out;
}

/** Direct Debit indemnity claims on real plans (Stripe reports them as disputes), unless the claim was overturned. */
export async function claims(marks: TestMarks, opts: { from?: Date; to?: Date } = {}): Promise<Claim[]> {
  const rows = await prisma.planDispute.findMany({
    where: {
      status: { not: "won" },
      createdAt: { ...(opts.from ? { gte: opts.from } : {}), ...(opts.to ? { lt: opts.to } : {}) },
      engineerId: { notIn: marks.engineers },
    },
    select: { createdAt: true, planId: true, amountPence: true },
  });
  const planIds = [...new Set(rows.map((r) => r.planId).filter((v): v is string => Boolean(v)))];
  const real = new Set(
    planIds.length ? (await prisma.plan.findMany({ where: { id: { in: planIds }, ...realPlanWhere(marks) }, select: { id: true } })).map((p) => p.id) : [],
  );
  return rows.filter((r) => !r.planId || real.has(r.planId)).map((r) => ({ at: r.createdAt, planId: r.planId, amountPence: r.amountPence }));
}

/** Totals of some payments: how many, how much, what went back in refunds and claims, and TradeSura's fee after its refunded share. */
export function paymentTotals(ps: Payment[], rs: Refund[] = [], cs: Claim[] = []) {
  const gross = ps.reduce((n, p) => n + p.amountPence, 0);
  const refunded = rs.reduce((n, r) => n + r.amountPence, 0);
  const claimed = cs.reduce((n, c) => n + c.amountPence, 0);
  const fee = ps.reduce((n, p) => n + p.feePence, 0) - rs.reduce((n, r) => n + r.feeRefundedPence, 0);
  return { count: ps.length, grossPence: gross, refundedPence: refunded, claimedPence: claimed, netPence: gross - refunded - claimed, feePence: fee };
}

/** When each plan was first paid for, from payments(). */
export function firstPaidByPlan(ps: Payment[]): Map<string, Date> {
  const first = new Map<string, Date>();
  for (const p of ps) if (!first.has(p.planId)) first.set(p.planId, p.paidAt);
  return first;
}

// --- Offers ---------------------------------------------------------------------

export type Delivery = "delivered" | "failed" | "unconfirmed";
export type OfferChannel = "sms" | "whatsapp";

export type Offer = { planId: string; engineerId: string; customerId: string; channel: OfferChannel; sentAt: Date; openedAt: Date | null; delivery: Delivery };

/**
 * Whether an offer arrived, as far as anything recorded shows (see the top of
 * this file). `text` is the offer's OutboundSms row, when the event names one.
 */
export function deliveryOf(o: { channel: string | null; openedAt: Date | null; text?: { deliveredAt: Date | null; failedAt: Date | null } | null }): Delivery {
  if (o.openedAt) return "delivered";
  if (o.channel === "whatsapp") return "unconfirmed";
  if (!o.text) return "delivered";
  if (o.text.deliveredAt) return "delivered";
  return o.text.failedAt ? "failed" : "unconfirmed";
}

type OfferRow = {
  planId: string;
  engineerId: string;
  customerId: string;
  channel: string | null;
  sentAt: Date;
  openedAt: Date | null;
  smsId: string | null;
  deliveredAt: Date | null;
  failedAt: Date | null;
};

/** Offers on real plans, by when they were sent (or for the given plans, whenever sent). */
export async function offers(marks: TestMarks, opts: { from?: Date; to?: Date; planIds?: string[]; engineerIds?: string[] } = {}): Promise<Offer[]> {
  const rows = await bounded(prisma.$queryRaw<OfferRow[]>`
    SELECT p.id AS "planId", p."engineerId", p."customerId", s.channel, s.ts AS "sentAt", p."linkOpenedAt" AS "openedAt",
      t.id AS "smsId", t."deliveredAt", t."failedAt"
    FROM (
      SELECT DISTINCT ON (meta->>'planId') meta->>'planId' AS "planId", meta->>'channel' AS channel, meta->>'smsId' AS "smsId", ts
      FROM "Event"
      WHERE name = 'offer_sent'
        ${opts.from ? Prisma.sql`AND ts >= ${opts.from}` : Prisma.empty}
        ${opts.to ? Prisma.sql`AND ts < ${opts.to}` : Prisma.empty}
        ${opts.planIds ? Prisma.sql`AND meta->>'planId' = ANY(${opts.planIds}::text[])` : Prisma.empty}
      ORDER BY meta->>'planId', ts
    ) s
    JOIN "Plan" p ON p.id = s."planId"
    JOIN "Engineer" e ON e.id = p."engineerId"
    LEFT JOIN "OutboundSms" t ON t.id = s."smsId"
    WHERE ${realPlanSql(marks)}
      ${opts.engineerIds ? Prisma.sql`AND p."engineerId" = ANY(${opts.engineerIds}::text[])` : Prisma.empty}
    ORDER BY s.ts`);
  return rows.map(({ smsId, deliveredAt, failedAt, ...r }) => {
    const channel: OfferChannel = r.channel === "whatsapp" ? "whatsapp" : "sms";
    return { ...r, channel, delivery: deliveryOf({ channel, openedAt: r.openedAt, text: smsId ? { deliveredAt, failedAt } : null }) };
  });
}

export type MadeChannel = OfferChannel | "show";

export type OfferMade = {
  key: string;
  planId: string | null;
  engineerId: string;
  customerId: string | null;
  soldById: string | null;
  channel: MadeChannel;
  sentAt: Date;
  openedAt: Date | null;
  activatedAt: Date | null;
  delivery: Delivery;
  reason: string | null;
  variant: string | null;
};

type MadeRow = {
  key: string;
  planId: string | null;
  engineerId: string;
  customerId: string | null;
  soldById: string | null;
  channel: string | null;
  sentAt: Date;
  openedAt: Date | null;
  activatedAt: Date | null;
  smsId: string | null;
  deliveredAt: Date | null;
  failedAt: Date | null;
  reason: string | null;
  variant: string | null;
};

export type MadeScope = { engineerId: string } | { soldById: string };

export async function offersMade(marks: TestMarks, range: Range, scope?: MadeScope): Promise<OfferMade[]> {
  const real = scope
    ? Prisma.sql`TRUE`
    : Prisma.sql`e."deletedAt" IS NULL AND NOT (e.id = ANY(${marks.engineers}::text[])) AND (p."customerId" IS NULL OR NOT (p."customerId" = ANY(${marks.customers}::text[])))`;
  const linkScope = !scope
    ? Prisma.empty
    : "engineerId" in scope
      ? Prisma.sql`AND p."engineerId" = ${scope.engineerId}`
      : Prisma.sql`AND COALESCE(p."soldById", s."soldById") = ${scope.soldById}`;
  const showScope = !scope
    ? Prisma.empty
    : "engineerId" in scope
      ? Prisma.sql`AND os."engineerId" = ${scope.engineerId}`
      : Prisma.sql`AND os."soldById" = ${scope.soldById}`;
  const rows = await bounded(prisma.$queryRaw<MadeRow[]>`
    SELECT 'sent:' || s."planId" AS key, p.id AS "planId", p."engineerId", p."customerId", COALESCE(p."soldById", s."soldById") AS "soldById",
      s.channel, s.ts AS "sentAt", p."linkOpenedAt" AS "openedAt", p."activatedAt", t.id AS "smsId", t."deliveredAt", t."failedAt",
      COALESCE(os.reason, s.reason) AS reason, os.variant
    FROM (
      SELECT DISTINCT ON (meta->>'planId') meta->>'planId' AS "planId", meta->>'channel' AS channel, meta->>'smsId' AS "smsId",
        meta->>'soldById' AS "soldById", meta->>'reason' AS reason, ts
      FROM "Event"
      WHERE name = 'offer_sent' AND ts >= ${range.from} AND ts < ${range.to}
      ORDER BY meta->>'planId', ts
    ) s
    JOIN "Plan" p ON p.id = s."planId"
    JOIN "Engineer" e ON e.id = p."engineerId"
    LEFT JOIN "OutboundSms" t ON t.id = s."smsId"
    LEFT JOIN "OfferSession" os ON os."planId" = p.id
    WHERE ${real} ${linkScope}
    UNION ALL
    SELECT 'shown:' || os.id AS key, p.id AS "planId", os."engineerId", p."customerId", os."soldById",
      'show' AS channel, os."createdAt" AS "sentAt", NULL::timestamp AS "openedAt", p."activatedAt", NULL AS "smsId", NULL::timestamp AS "deliveredAt", NULL::timestamp AS "failedAt",
      os.reason, os.variant
    FROM "OfferSession" os
    JOIN "Engineer" e ON e.id = os."engineerId"
    LEFT JOIN "Plan" p ON p.id = os."planId"
    WHERE os.channel = 'show' AND os."createdAt" >= ${range.from} AND os."createdAt" < ${range.to} AND ${real} ${showScope}
    UNION ALL
    SELECT 'session:' || os.id AS key, p.id AS "planId", os."engineerId", p."customerId", COALESCE(p."soldById", os."soldById") AS "soldById",
      os.channel, os."createdAt" AS "sentAt", p."linkOpenedAt" AS "openedAt", p."activatedAt", NULL AS "smsId", NULL::timestamp AS "deliveredAt", NULL::timestamp AS "failedAt",
      os.reason, os.variant
    FROM "OfferSession" os
    JOIN "Engineer" e ON e.id = os."engineerId"
    LEFT JOIN "Plan" p ON p.id = os."planId"
    WHERE os.channel <> 'show' AND os."createdAt" >= ${range.from} AND os."createdAt" < ${range.to} AND ${real} ${showScope}
      AND NOT EXISTS (
        SELECT 1 FROM "Event" ev
        WHERE ev.name = 'offer_sent' AND ev.meta->>'planId' = os."planId"
          AND ev.ts >= os."createdAt" - INTERVAL '1 day' AND ev.ts < os."createdAt" + INTERVAL '1 day'
      )
    ORDER BY "sentAt"`);
  return rows.map(({ smsId, deliveredAt, failedAt, ...r }) => {
    const channel: MadeChannel = r.channel === "show" ? "show" : r.channel === "whatsapp" ? "whatsapp" : "sms";
    const delivery: Delivery = channel === "show" ? "delivered" : deliveryOf({ channel, openedAt: r.openedAt, text: smsId ? { deliveredAt, failedAt } : null });
    return { ...r, channel, delivery };
  });
}

/** Offers counted the way every headline counts them: delivered, with the others beside. */
export function offerCounts(os: { delivery: Delivery }[]) {
  return {
    total: os.length,
    delivered: os.filter((o) => o.delivery === "delivered").length,
    failed: os.filter((o) => o.delivery === "failed").length,
    unconfirmed: os.filter((o) => o.delivery === "unconfirmed").length,
  };
}

// --- Engineers ------------------------------------------------------------------

export function liveWhere(at: Date) {
  return {
    gasSafeVerifiedAt: { not: null, lt: at },
    gasSafeCardReadId: { not: null },
    AND: [
      { OR: [{ deletedAt: null }, { deletedAt: { gte: at } }] },
      { OR: [{ bannedAt: null }, { bannedAt: { gte: at } }] },
      { OR: [{ pausedAt: null }, { pausedAt: { gte: at } }] },
      { OR: [{ leftAt: null }, { leftAt: { gte: at } }] },
    ],
  } satisfies Prisma.EngineerWhereInput;
}

export function isLive(e: { gasSafeVerifiedAt: Date | null; gasSafeCardReadId: string | null; deletedAt?: Date | null; bannedAt: Date | null; pausedAt: Date | null; leftAt: Date | null }): boolean {
  return Boolean(e.gasSafeVerifiedAt && e.gasSafeCardReadId && !e.deletedAt && !e.bannedAt && !e.pausedAt && !e.leftAt);
}

const capNow = (at: Date) => {
  const now = new Date();
  return at > now ? now : at;
};

export function liveEngineerCount(marks: TestMarks, at: Date) {
  return prisma.engineer.count({ where: { ownerId: null, id: { notIn: marks.engineers }, ...liveWhere(capNow(at)) } });
}

export async function liveEngineerIds(marks: TestMarks, at: Date, engineerIds?: string[]): Promise<Set<string>> {
  const rows = await prisma.engineer.findMany({
    where: { id: { notIn: marks.engineers, ...(engineerIds ? { in: engineerIds } : {}) }, ...liveWhere(capNow(at)) },
    select: { id: true },
  });
  return new Set(rows.map((r) => r.id));
}

export type LivePlanRow = { planId: string; engineerId: string; customerId: string; paid: boolean; inCoolingOff: boolean };

export async function livePlansAt(marks: TestMarks, at: Date, engineerIds?: string[]): Promise<LivePlanRow[]> {
  const when = capNow(at);
  const rows = await bounded(prisma.$queryRaw<{ planId: string; engineerId: string; customerId: string; coolingOffEndsAt: Date | null }[]>`
    SELECT p.id AS "planId", p."engineerId", p."customerId", p."coolingOffEndsAt" FROM "Plan" p JOIN "Engineer" e ON e.id = p."engineerId"
    WHERE p."activatedAt" < ${when} AND (p."cancelledAt" IS NULL OR p."cancelledAt" >= ${when}) AND p."mandateStatus" <> 'pending'
      AND ${realPlanSql(marks)}
      ${engineerIds ? Prisma.sql`AND p."engineerId" = ANY(${engineerIds}::text[])` : Prisma.empty}`);
  if (!rows.length) return [];
  const paid = new Set((await payments(marks, { to: when, planIds: rows.map((r) => r.planId) })).map((p) => p.planId));
  return rows.map(({ coolingOffEndsAt, ...r }) => ({ ...r, paid: paid.has(r.planId), inCoolingOff: Boolean(coolingOffEndsAt && coolingOffEndsAt > when) }));
}

export function payingCustomersOf(rows: LivePlanRow[]): Map<string, number> {
  const seen = new Map<string, Set<string>>();
  for (const r of rows) {
    if (!r.paid) continue;
    const set = seen.get(r.engineerId) ?? new Set<string>();
    set.add(r.customerId);
    seen.set(r.engineerId, set);
  }
  return new Map([...seen].map(([id, set]) => [id, set.size]));
}

/** Customers with nothing collected yet: still inside their 14-day cooling-off period, or past it with the first payment not in (failed or late). */
export function unpaidCustomersOf(rows: LivePlanRow[]): { coolingOff: number; awaitingPayment: number } {
  const paid = new Set(rows.filter((r) => r.paid).map((r) => r.customerId));
  const unpaid = rows.filter((r) => !paid.has(r.customerId));
  const coolingOff = new Set(unpaid.filter((r) => r.inCoolingOff).map((r) => r.customerId));
  const awaiting = new Set(unpaid.filter((r) => !coolingOff.has(r.customerId)).map((r) => r.customerId));
  return { coolingOff: coolingOff.size, awaitingPayment: awaiting.size };
}

export async function payingCustomerCounts(marks: TestMarks, at: Date, engineerIds?: string[]): Promise<Map<string, number>> {
  return payingCustomersOf(await livePlansAt(marks, at, engineerIds));
}

export async function activeEngineerIds(marks: TestMarks, at: Date, engineerIds?: string[]): Promise<Set<string>> {
  const [live, paying] = await Promise.all([liveEngineerIds(marks, at, engineerIds), payingCustomerCounts(marks, at, engineerIds)]);
  return new Set([...live].filter((id) => (paying.get(id) ?? 0) > 0));
}

export async function wentLiveCount(marks: TestMarks, range: Range) {
  return prisma.engineer.count({
    where: { ...realEngineerWhere(marks), gasSafeVerifiedAt: { gte: range.from, lt: range.to }, gasSafeCardReadId: { not: null } },
  });
}

/** When each engineer last sent a delivered offer; engineers who never have aren't in the map. */
export async function lastDeliveredOffers(marks: TestMarks, engineerIds: string[]): Promise<Map<string, Date>> {
  const last = new Map<string, Date>();
  if (!engineerIds.length) return last;
  for (const o of await offers(marks, { engineerIds })) {
    if (o.delivery !== "delivered") continue;
    const seen = last.get(o.engineerId);
    if (!seen || o.sentAt > seen) last.set(o.engineerId, o.sentAt);
  }
  return last;
}

export const CALL_LADDER = [
  { step: 1, label: "Push", channel: "push", fromDays: 3 },
  { step: 2, label: "WhatsApp", channel: "whatsapp", fromDays: 5 },
  { step: 3, label: "Email", channel: "email", fromDays: 7 },
  { step: 4, label: "Call list", channel: "call", fromDays: 10 },
] as const;

export type LadderStep = (typeof CALL_LADDER)[number];

export function ladderStep(days: number): LadderStep | null {
  return [...CALL_LADDER].reverse().find((s) => days >= s.fromDays) ?? null;
}

/** Whole days from one instant to another. */
export const daysBetween = (from: Date, to: Date) => Math.floor((to.getTime() - from.getTime()) / DAY_MS);

/** Cancellations are counted over this many days (the cancel rate, below). */
export const CANCEL_RATE_WINDOW_DAYS = 90;

export const CANCEL_FLAG_RULE = { minCustomers: 10, minCancelled: 2, timesAverage: 2 } as const;

async function cancelCounts(marks: TestMarks, at: Date, engineerIds?: string[]) {
  const since = new Date(at.getTime() - CANCEL_RATE_WINDOW_DAYS * DAY_MS);
  const real = realPlanWhere(marks);
  const only = engineerIds ? { engineerId: { in: engineerIds } } : {};
  const [cancelled, live] = await Promise.all([
    prisma.plan.groupBy({ by: ["engineerId"], where: { AND: [real, only, { activatedAt: { not: null }, cancelledAt: { gte: since, lt: at } }] }, _count: { _all: true } }),
    prisma.plan.groupBy({ by: ["engineerId"], where: { AND: [real, only, { status: { in: ["ACTIVE", "PAUSED"] } }] }, _count: { _all: true } }),
  ]);
  return { cancelled: new Map(cancelled.map((c) => [c.engineerId, c._count._all])), live: new Map(live.map((l) => [l.engineerId, l._count._all])) };
}

async function averageCancelRate(marks: TestMarks, at: Date) {
  const all = await cancelCounts(marks, at);
  const sum = (m: Map<string, number>) => [...m.values()].reduce((n, v) => n + v, 0);
  return cancelRatePercent(sum(all.cancelled), sum(all.live));
}

export type CancelRate = {
  percent: number | null;
  cancelled: number;
  live: number;
  windowDays: number;
  averagePercent: number | null;
  rule: typeof CANCEL_FLAG_RULE;
  flagged: boolean;
};

export async function cancelRates(marks: TestMarks, engineerIds: string[], at = new Date()): Promise<Map<string, CancelRate>> {
  const [counts, averagePercent] = await Promise.all([cancelCounts(marks, at, engineerIds), averageCancelRate(marks, at)]);
  return new Map(
    engineerIds.map((id) => {
      const cancelled = counts.cancelled.get(id) ?? 0;
      const live = counts.live.get(id) ?? 0;
      const percent = cancelRatePercent(cancelled, live);
      const flagged =
        percent !== null &&
        averagePercent !== null &&
        live + cancelled >= CANCEL_FLAG_RULE.minCustomers &&
        cancelled >= CANCEL_FLAG_RULE.minCancelled &&
        percent > CANCEL_FLAG_RULE.timesAverage * averagePercent;
      return [id, { percent, cancelled, live, windowDays: CANCEL_RATE_WINDOW_DAYS, averagePercent, rule: CANCEL_FLAG_RULE, flagged }];
    }),
  );
}

export async function cancelRateOf(marks: TestMarks, engineerId: string, at = new Date()) {
  return (await cancelRates(marks, [engineerId], at)).get(engineerId)!;
}

// --- The activation steps -------------------------------------------------------

export type FunnelStep = "signed_up" | "verified" | "plan_live" | "payments_set_up" | "first_payment";

/**
 * The funnel's steps, in order. Each step counts only engineers who reached
 * every step before it, so none can be bigger than the last. Reorder or add
 * here; every reader follows.
 */
export const FUNNEL_STEPS: readonly FunnelStep[] = ["signed_up", "verified", "plan_live", "payments_set_up", "first_payment"];

export const STEP_LABELS: Record<FunnelStep, string> = {
  signed_up: "Signed up",
  verified: "Card check passed",
  plan_live: "First plan live",
  payments_set_up: "Payments set up",
  first_payment: "First payment",
};

/** Where one engineer is: whether each step is reached, and when (if that's recorded). */
export type Milestones = Record<FunnelStep, { reached: boolean; at: Date | null }>;

type MilestoneRow = {
  id: string;
  createdAt: Date;
  verifiedAt: Date | null;
  tierLive: boolean;
  planLiveAt: Date | null;
  chargesEnabled: boolean;
  paymentsAt: Date | null;
};

/**
 * Each step for some engineers, from the same sources everywhere:
 * - verified: approved in the verification queue;
 * - first plan live: one of their own plans published (on sale now or since stopped);
 * - payments set up: their Stripe account can take payments now, the same
 *   flag the record's Payments panel shows (with the date Stripe first said so);
 * - first payment: their first payment, as payments() counts them.
 */
export async function milestones(marks: TestMarks, where: { ids: string[] } | { signedUp: Range }): Promise<Map<string, Milestones>> {
  const scope =
    "ids" in where
      ? Prisma.sql`e.id = ANY(${where.ids}::text[])`
      : Prisma.sql`e."ownerId" IS NULL AND e."deletedAt" IS NULL AND NOT (e.id = ANY(${marks.engineers}::text[]))
          AND e."createdAt" >= ${where.signedUp.from} AND e."createdAt" < ${where.signedUp.to}`;
  const rows = await bounded(prisma.$queryRaw<MilestoneRow[]>`
    WITH e AS (
      SELECT id, "createdAt",
        CASE WHEN "gasSafeCardReadId" IS NOT NULL THEN "gasSafeVerifiedAt" END AS "gasSafeVerifiedAt",
        "stripeChargesEnabled"
      FROM "Engineer" e WHERE ${scope}),
    payments AS (
      SELECT "actorId" AS id, min(ts) AS at FROM "Event"
      WHERE name = 'stripe_onboarded' AND "actorId" IN (SELECT id FROM e) GROUP BY 1
    ),
    plan_live AS (
      SELECT "actorId" AS id, min(ts) AS at FROM "Event"
      WHERE name = 'plan_live' AND "actorType" = 'ENGINEER' AND "actorId" IN (SELECT id FROM e) GROUP BY 1
    ),
    tiers AS (
      SELECT DISTINCT "engineerId" AS id FROM "PlanTier" WHERE status IN ('LIVE', 'STOPPED') AND "engineerId" IN (SELECT id FROM e)
    )
    SELECT e.id, e."createdAt", e."gasSafeVerifiedAt" AS "verifiedAt", tiers.id IS NOT NULL AS "tierLive", plan_live.at AS "planLiveAt",
      e."stripeChargesEnabled" AS "chargesEnabled", payments.at AS "paymentsAt"
    FROM e
    LEFT JOIN payments ON payments.id = e.id
    LEFT JOIN plan_live ON plan_live.id = e.id
    LEFT JOIN tiers ON tiers.id = e.id`);
  const paid = rows.length ? await payments(marks, { engineerIds: rows.map((r) => r.id) }) : [];
  const firstPaid = new Map<string, Date>();
  for (const p of paid) if (!firstPaid.has(p.engineerId)) firstPaid.set(p.engineerId, p.paidAt);
  return new Map(
    rows.map((r) => [
      r.id,
      {
        signed_up: { reached: true, at: r.createdAt },
        verified: { reached: Boolean(r.verifiedAt), at: r.verifiedAt },
        plan_live: { reached: r.tierLive || Boolean(r.planLiveAt), at: r.planLiveAt },
        payments_set_up: { reached: r.chargesEnabled, at: r.chargesEnabled ? r.paymentsAt : null },
        first_payment: { reached: firstPaid.has(r.id), at: firstPaid.get(r.id) ?? null },
      },
    ]),
  );
}

const median = (xs: number[]) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

/**
 * When an engineer reached each step in order: a step counts as reached once
 * it and every step before it are done, so one done early (payments set up
 * before the first plan went live) is reached with the step before it, 0 days
 * later. Null from the first step whose date isn't recorded.
 */
export function reachedAt(m: Milestones, steps: readonly FunnelStep[] = FUNNEL_STEPS): (Date | null)[] {
  let latest: Date | null = null;
  let known = true;
  return steps.map((step) => {
    const at = m[step].at;
    if (!known || !m[step].reached || !at) {
      known = false;
      return null;
    }
    if (!latest || at > latest) latest = at;
    return latest;
  });
}

/**
 * The funnel over some engineers' milestones: at each step, those who
 * reached it and every step before it, and the median days from reaching the
 * step before to reaching it (reachedAt), over those whose dates are known;
 * `medianOf` says how many that is, so a median from a handful shows as one
 * (QA-09).
 */
export function funnelOf(all: Milestones[], steps: readonly FunnelStep[] = FUNNEL_STEPS) {
  let still = all;
  const start = all.length;
  const reached = new Map(all.map((m) => [m, reachedAt(m, steps)]));
  return steps.map((step, i) => {
    const before = still.length;
    still = still.filter((m) => m[step].reached);
    const gaps = i
      ? still.flatMap((m) => {
          const [a, b] = [reached.get(m)![i - 1], reached.get(m)![i]];
          return a && b ? [(b.getTime() - a.getTime()) / DAY_MS] : [];
        })
      : [];
    return {
      key: step,
      label: STEP_LABELS[step],
      count: still.length,
      ofStart: start ? still.length / start : 0,
      fromPrevious: before ? still.length / before : 0,
      medianDaysFromPrevious: i === 0 ? null : median(gaps),
      medianOf: gaps.length,
    };
  });
}

// --- Customers ------------------------------------------------------------------

/**
 * Where a customer is with a plan, from the offer to the end:
 * offered (sent, failed, not confirmed or opened) → thinking about it (picked
 * a plan or opened the Direct Debit form, not finished) → started Direct
 * Debit (mandate in place, nothing collected yet: the cooling-off period) →
 * active (paid at least once; or paused, or a payment failing) → cancelled.
 */
export type CustomerStatus =
  | "offer_sent"
  | "offer_failed"
  | "offer_unconfirmed"
  | "offer_opened"
  | "thinking"
  | "dd_started"
  | "active"
  | "payment_failing"
  | "paused"
  | "cancelled"
  | "no_plan";

export type StatusPlan = {
  status: "PENDING" | "ACTIVE" | "PAUSED" | "CANCELLED";
  mandateStatus: string | null;
  priceMonthlyPence: number | null;
  linkOpenedAt: Date | null;
  paymentFailedAt: Date | null;
  paymentRecoveredAt: Date | null;
};

/** `offer` is the plan's offer (null for a plan the customer started on the website); `paid`, whether payments() has one for it. */
export function customerStatus(plan: StatusPlan | null, facts: { offer: { delivery: Delivery } | null; paid: boolean }): CustomerStatus {
  if (!plan) return "no_plan";
  if (plan.status === "CANCELLED") return "cancelled";
  if (plan.status === "PAUSED") return "paused";
  if (plan.status === "ACTIVE") {
    if (plan.paymentFailedAt && !plan.paymentRecoveredAt) return "payment_failing";
    return facts.paid ? "active" : "dd_started";
  }
  // Not finished signing up: how far they got. Picking a plan sets its price
  // and opening the Direct Debit form marks the mandate pending.
  if (plan.mandateStatus === "pending" || plan.priceMonthlyPence !== null) return "thinking";
  if (plan.linkOpenedAt) return "offer_opened";
  if (facts.offer?.delivery === "failed") return "offer_failed";
  if (facts.offer?.delivery === "unconfirmed") return "offer_unconfirmed";
  return "offer_sent";
}
