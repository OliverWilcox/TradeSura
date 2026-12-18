import { prisma } from "@/lib/db";
import { brandName, displayName } from "@/lib/engineer";
import { adminEvent } from "@/lib/admin-api/audit";
import { conflict, notFound } from "@/lib/admin-api/route";
import type { AdminPrincipal } from "@/lib/admin-api/token";
import type { AdminPermission } from "@/lib/admin-api/permissions";
import { realPlanWhere, testMarks } from "@/lib/admin/metrics";
import { listVerifications } from "@/lib/admin/verifications";
import { foundingDeadlineFrom, foundingDeadlineKey, spotEndsAt } from "@/lib/founding";
import { yearlyPricePence } from "@/lib/billing-interval";

export const INBOX_LOOKBACK_DAYS = 180;
export const RESERVATION_WARNING_DAYS = 7;
export const NEW_RESERVATION_DAYS = 7;
export const SPOT_WARNING_DAYS = 14;
export const RELEASED_RECENT_DAYS = 7;
export const INBOX_ITEMS_PER_SECTION = 50;
export const INBOX_KEY = /^(report|payment|refund|cancel|reservation_ending|reservation_new|spot_ending|spot_released):[A-Za-z0-9_.:-]{1,120}$/;

const DAY_MS = 86_400_000;

export type InboxItem = {
  key: string;
  kind: "problem_report" | "safety_complaint" | "failed_payment" | "refund_failed" | "cancellation_failed" | "reservation_ending" | "reservation_new" | "spot_ending" | "spot_released";
  title: string;
  detail: string | null;
  message: string | null;
  at: string;
  due: string | null;
  urgent: boolean;
  link: { type: "customer" | "engineer" | "town"; id: string } | null;
  customer: { id: string; name: string } | null;
  engineer: { id: string; name: string } | null;
  amountPence: number | null;
};

type Section = { total: number; urgent: number; page: number; pageCount: number; size: number; items: InboxItem[] };
export type InboxPages = { reports?: number; payments?: number; founding?: number };

export type Inbox = {
  reports: Section | null;
  verification: {
    total: number;
    counts: { card: number; register: number; no_card: number; recheck: number; duplicates: number };
    items: { id: string; name: string; business: string; stage: string; waitingSince: string | null }[];
  } | null;
  payments: Section | null;
  founding: Section | null;
  handled: { key: string; title: string; note: string | null; by: string | null; at: string }[];
};

const can = (admin: Pick<AdminPrincipal, "permissions">, p: AdminPermission) => admin.permissions.includes(p);

async function resolvedKeys(): Promise<Set<string>> {
  const since = new Date(Date.now() - (INBOX_LOOKBACK_DAYS + 60) * DAY_MS);
  const rows = await prisma.event.findMany({ where: { name: "inbox_item_resolved", ts: { gte: since } }, select: { meta: true } });
  return new Set(rows.map((r) => (r.meta as { key?: string } | null)?.key).filter((k): k is string => typeof k === "string"));
}

const section = (items: InboxItem[], done: Set<string>, page = 1): Section => {
  const open = items.filter((i) => !done.has(i.key));
  const pageCount = Math.max(1, Math.ceil(open.length / INBOX_ITEMS_PER_SECTION));
  const at = Math.min(Math.max(1, Math.floor(page) || 1), pageCount);
  return {
    total: open.length,
    urgent: open.filter((i) => i.urgent).length,
    page: at,
    pageCount,
    size: INBOX_ITEMS_PER_SECTION,
    items: open.slice((at - 1) * INBOX_ITEMS_PER_SECTION, at * INBOX_ITEMS_PER_SECTION),
  };
};

const reportRank = (i: InboxItem) => (i.kind === "safety_complaint" ? 0 : i.urgent ? 1 : 2);

async function reportItems(now: Date, only: { done?: Set<string>; id?: string } = {}): Promise<InboxItem[]> {
  const marks = await testMarks();
  const since = new Date(now.getTime() - INBOX_LOOKBACK_DAYS * DAY_MS);
  const handled = only.done ? [...only.done].filter((k) => k.startsWith("report:")).map((k) => k.slice("report:".length)) : [];
  const notHandled = only.id ? { id: only.id } : handled.length ? { id: { notIn: handled } } : {};
  const [safety, reports] = await Promise.all([
    prisma.event.findMany({ where: { name: "safety_complaint", ts: { gte: since }, ...notHandled }, orderBy: { ts: "desc" } }),
    prisma.event.findMany({ where: { name: "problem_reported", ts: { gte: since }, ...notHandled }, orderBy: { ts: "desc" }, take: 2000 }),
  ]);
  const events = [...safety, ...reports];
  const meta = events.map((ev) => ({ ev, m: (ev.meta ?? {}) as Record<string, unknown> }));
  const planIds = [...new Set(meta.map(({ m }) => m.planId).filter((v): v is string => typeof v === "string"))];
  const customerIds = [
    ...new Set(meta.map(({ ev, m }) => (typeof m.customerId === "string" ? m.customerId : ev.actorType === "CUSTOMER" ? ev.actorId : null)).filter((v): v is string => Boolean(v))),
  ];
  const [plans, customers] = await Promise.all([
    planIds.length ? prisma.plan.findMany({ where: { id: { in: planIds } }, select: { id: true, ref: true, customerId: true } }) : [],
    customerIds.length || planIds.length
      ? prisma.customer.findMany({
          where: { OR: [{ id: { in: customerIds } }, { plans: { some: { id: { in: planIds } } } }], engineer: { deletedAt: null } },
          select: { id: true, firstName: true, lastName: true, engineerId: true, engineer: { select: { id: true, tradingName: true, legalName: true, slug: true } } },
        })
      : [],
  ]);
  const planById = new Map(plans.map((p) => [p.id, p]));
  const customerById = new Map(customers.map((c) => [c.id, c]));
  const out: InboxItem[] = [];
  for (const { ev, m } of meta) {
    const planId = typeof m.planId === "string" ? m.planId : null;
    const customerId = (typeof m.customerId === "string" ? m.customerId : null) ?? (planId ? planById.get(planId)?.customerId : null) ?? (ev.actorType === "CUSTOMER" ? ev.actorId : null);
    const c = customerId ? customerById.get(customerId) : undefined;
    if (!c) continue;
    if (marks.customers.includes(c.id) || marks.engineers.includes(c.engineerId)) continue;
    const safety = ev.name === "safety_complaint";
    const message = typeof (safety ? m.reason : m.message) === "string" ? ((safety ? m.reason : m.message) as string) : null;
    const emergency = Boolean(m.emergency);
    out.push({
      key: `report:${ev.id}`,
      kind: safety ? "safety_complaint" : "problem_report",
      title: safety ? "Safety complaint" : emergency ? "Problem report: gas emergency wording" : "Problem report",
      detail: [planId ? planById.get(planId)?.ref : null, safety && m.from === "admin" ? "Logged by an admin" : null].filter(Boolean).join(" · ") || null,
      message,
      at: ev.ts.toISOString(),
      due: null,
      urgent: safety || emergency,
      link: { type: "customer", id: c.id },
      customer: { id: c.id, name: `${c.firstName} ${c.lastName}`.trim() },
      engineer: { id: c.engineer.id, name: displayName(c.engineer) },
      amountPence: null,
    });
  }
  return out.sort((a, b) => reportRank(a) - reportRank(b) || b.at.localeCompare(a.at));
}

async function paymentItems(now: Date): Promise<InboxItem[]> {
  const marks = await testMarks();
  const plans = await prisma.plan.findMany({
    where: { ...realPlanWhere(marks), paymentFailedAt: { not: null }, paymentRecoveredAt: null, status: { in: ["ACTIVE", "PAUSED"] } },
    orderBy: { paymentFailedAt: "asc" },
    take: 2000,
    select: {
      id: true,
      ref: true,
      paymentFailedAt: true,
      priceMonthlyPence: true,
      billingInterval: true,
      customer: { select: { id: true, firstName: true, lastName: true } },
      engineer: { select: { id: true, tradingName: true, legalName: true, slug: true } },
    },
  });
  return plans.map((p) => {
    const days = Math.floor((now.getTime() - p.paymentFailedAt!.getTime()) / DAY_MS);
    return {
      key: `payment:${p.id}:${p.paymentFailedAt!.getTime()}`,
      kind: "failed_payment" as const,
      title: "Failed payment",
      detail: p.ref,
      message: null,
      at: p.paymentFailedAt!.toISOString(),
      due: null,
      urgent: days >= 7,
      link: { type: "customer" as const, id: p.customer.id },
      customer: { id: p.customer.id, name: `${p.customer.firstName} ${p.customer.lastName}`.trim() },
      engineer: { id: p.engineer.id, name: displayName(p.engineer) },
      amountPence: p.priceMonthlyPence === null ? null : p.billingInterval === "year" ? yearlyPricePence(p.priceMonthlyPence) : p.priceMonthlyPence,
    };
  });
}

async function refundItems(now: Date, only: { id?: string } = {}): Promise<InboxItem[]> {
  const marks = await testMarks();
  const events = await prisma.event.findMany({
    where: {
      name: { in: ["cooling_off_refund_failed", "cancellation_failed"] },
      ts: { gte: new Date(now.getTime() - INBOX_LOOKBACK_DAYS * DAY_MS) },
      ...(only.id ? { id: only.id } : {}),
    },
    orderBy: { ts: "desc" },
    take: 2000,
  });
  const planIds = [...new Set(events.map((ev) => (ev.meta as { planId?: unknown } | null)?.planId).filter((v): v is string => typeof v === "string"))];
  const plans = planIds.length
    ? await prisma.plan.findMany({
        where: { id: { in: planIds }, engineer: { deletedAt: null } },
        select: {
          id: true,
          ref: true,
          status: true,
          cancelRequestedAt: true,
          customer: { select: { id: true, firstName: true, lastName: true } },
          engineer: { select: { id: true, tradingName: true, legalName: true, slug: true } },
        },
      })
    : [];
  const planById = new Map(plans.map((p) => [p.id, p]));
  const out: InboxItem[] = [];
  for (const ev of events) {
    const m = (ev.meta ?? {}) as Record<string, unknown>;
    const p = typeof m.planId === "string" ? planById.get(m.planId) : undefined;
    if (!p) continue;
    if (marks.customers.includes(p.customer.id) || marks.engineers.includes(p.engineer.id)) continue;
    const refund = ev.name === "cooling_off_refund_failed";
    if (!refund && (p.status === "CANCELLED" || (p.cancelRequestedAt && p.cancelRequestedAt > ev.ts))) continue;
    out.push({
      key: `${refund ? "refund" : "cancel"}:${ev.id}`,
      kind: refund ? "refund_failed" : "cancellation_failed",
      title: refund ? "Cooling-off refund failed: refund by hand" : "Cancellation didn't go through",
      detail: p.ref,
      message: null,
      at: ev.ts.toISOString(),
      due: null,
      urgent: true,
      link: { type: "customer", id: p.customer.id },
      customer: { id: p.customer.id, name: `${p.customer.firstName} ${p.customer.lastName}`.trim() },
      engineer: { id: p.engineer.id, name: displayName(p.engineer) },
      amountPence: refund && typeof m.amountPence === "number" ? m.amountPence : null,
    });
  }
  return out;
}

async function moneyItems(now: Date): Promise<InboxItem[]> {
  const [refunds, payments] = await Promise.all([refundItems(now), paymentItems(now)]);
  return [...refunds, ...payments];
}

async function foundingItems(now: Date): Promise<InboxItem[]> {
  const marks = await testMarks();
  const [codes, spots, released] = await Promise.all([
    prisma.claimCode.findMany({
      where: { claimedAt: { not: null }, redeemedByEngineerId: null, suppressedAt: null },
      select: { code: true, firstName: true, businessName: true, letterBatch: true, createdAt: true, reservedUntil: true, claimedAt: true, tradingTown: true, town: true, tradingTownSlug: true },
    }),
    prisma.topSpot.findMany({ where: { releasedAt: null }, select: { id: true, townSlug: true, engineerId: true, heldFrom: true } }),
    prisma.topSpot.findMany({
      where: { releasedAt: { gte: new Date(now.getTime() - RELEASED_RECENT_DAYS * DAY_MS) } },
      orderBy: { releasedAt: "desc" },
      select: { id: true, townSlug: true, engineerId: true, releasedAt: true, releaseReason: true },
    }),
  ]);
  const engineerIds = [...new Set([...spots, ...released].map((s) => s.engineerId))].filter((id) => !marks.engineers.includes(id));
  const [engineers, signed, towns] = await Promise.all([
    engineerIds.length ? prisma.engineer.findMany({ where: { id: { in: engineerIds } }, select: { id: true, tradingName: true, legalName: true, slug: true } }) : [],
    spots.length
      ? prisma.plan.groupBy({ by: ["engineerId"], where: { engineerId: { in: spots.map((s) => s.engineerId) }, activatedAt: { not: null } }, _count: { _all: true } })
      : [],
    prisma.townPage.findMany({ select: { slug: true, name: true } }),
  ]);
  const batches = [...new Set(codes.filter((c) => !c.reservedUntil).map((c) => c.letterBatch))];
  const settings = batches.length ? await prisma.appSetting.findMany({ where: { key: { in: batches.map(foundingDeadlineKey) } }, select: { key: true, value: true } }) : [];
  const batchSetting = new Map(settings.map((r) => [r.key, r.value]));
  const deadlineOf = (c: (typeof codes)[number]) => {
    const own = c.reservedUntil ? foundingDeadlineFrom(c.reservedUntil.toISOString().slice(0, 10), c.createdAt) : null;
    return own ?? foundingDeadlineFrom(batchSetting.get(foundingDeadlineKey(c.letterBatch)), c.createdAt);
  };
  const name = new Map(engineers.map((e) => [e.id, brandName(e)]));
  const hasCustomer = new Set(signed.map((s) => s.engineerId));
  const townName = new Map(towns.map((t) => [t.slug, t.name]));
  const town = (slug: string) => townName.get(slug) ?? slug.replace(/-/g, " ").replace(/\b\w/g, (ch) => ch.toUpperCase());
  const out: InboxItem[] = [];
  for (const c of codes) {
    const deadline = deadlineOf(c);
    const left = deadline.getTime() - now.getTime();
    const place = c.tradingTown ?? c.town ?? null;
    const who = `${c.firstName} at ${c.businessName}`;
    if (left <= RESERVATION_WARNING_DAYS * DAY_MS && left > -RESERVATION_WARNING_DAYS * DAY_MS) {
      out.push({
        key: `reservation_ending:${c.code}:${deadline.toISOString().slice(0, 10)}`,
        kind: "reservation_ending",
        title: left > 0 ? "Founding reservation ending" : "Founding reservation ended",
        detail: [who, place, c.code].filter(Boolean).join(" · "),
        message: null,
        at: c.claimedAt!.toISOString(),
        due: deadline.toISOString(),
        urgent: left <= 2 * DAY_MS,
        link: c.tradingTownSlug ? { type: "town", id: c.tradingTownSlug } : null,
        customer: null,
        engineer: null,
        amountPence: null,
      });
    } else if (c.claimedAt!.getTime() >= now.getTime() - NEW_RESERVATION_DAYS * DAY_MS) {
      out.push({
        key: `reservation_new:${c.code}`,
        kind: "reservation_new",
        title: "New Founding reservation",
        detail: [who, place, c.code].filter(Boolean).join(" · "),
        message: null,
        at: c.claimedAt!.toISOString(),
        due: deadline.toISOString(),
        urgent: false,
        link: c.tradingTownSlug ? { type: "town", id: c.tradingTownSlug } : null,
        customer: null,
        engineer: null,
        amountPence: null,
      });
    }
  }
  for (const s of spots) {
    if (marks.engineers.includes(s.engineerId) || hasCustomer.has(s.engineerId)) continue;
    const ends = spotEndsAt(s.heldFrom);
    const left = ends.getTime() - now.getTime();
    if (left > SPOT_WARNING_DAYS * DAY_MS) continue;
    out.push({
      key: `spot_ending:${s.id}`,
      kind: "spot_ending",
      title: left > 0 ? "Top spot ending without a customer" : "Top spot due for release",
      detail: `${town(s.townSlug)} · no customer signed yet`,
      message: null,
      at: s.heldFrom.toISOString(),
      due: ends.toISOString(),
      urgent: left <= 2 * DAY_MS,
      link: { type: "town", id: s.townSlug },
      customer: null,
      engineer: { id: s.engineerId, name: name.get(s.engineerId) ?? "Deleted engineer" },
      amountPence: null,
    });
  }
  const releaseReason: Record<string, string> = { no_customer: "no customer in time", left_town: "left the town", account_closed: "account closed", admin: "released by an admin", duplicate: "second spot for the same engineer" };
  for (const s of released) {
    if (marks.engineers.includes(s.engineerId)) continue;
    out.push({
      key: `spot_released:${s.id}`,
      kind: "spot_released",
      title: "Top spot released",
      detail: [town(s.townSlug), s.releaseReason ? (releaseReason[s.releaseReason] ?? s.releaseReason) : null].filter(Boolean).join(" · "),
      message: null,
      at: s.releasedAt!.toISOString(),
      due: null,
      urgent: false,
      link: { type: "town", id: s.townSlug },
      customer: null,
      engineer: { id: s.engineerId, name: name.get(s.engineerId) ?? "Deleted engineer" },
      amountPence: null,
    });
  }
  return out.sort((a, b) => (a.due ?? a.at).localeCompare(b.due ?? b.at));
}

async function recentlyHandled(): Promise<Inbox["handled"]> {
  const rows = await prisma.event.findMany({ where: { name: "inbox_item_resolved" }, orderBy: { ts: "desc" }, take: 20, select: { ts: true, meta: true } });
  return rows.map((r) => {
    const m = (r.meta ?? {}) as { key?: string; title?: string; note?: string; adminName?: string };
    return { key: m.key ?? "", title: m.title ?? "Item", note: m.note ?? null, by: m.adminName ?? null, at: r.ts.toISOString() };
  });
}

export async function inbox(admin: Pick<AdminPrincipal, "permissions">, now = new Date(), pages: InboxPages = {}): Promise<Inbox> {
  const done = await resolvedKeys();
  const [reports, verification, payments, founding, handled] = await Promise.all([
    can(admin, "customers:read") ? reportItems(now, { done }).then((items) => section(items, done, pages.reports)) : null,
    can(admin, "verification:read")
      ? listVerifications({ tab: "pending", page: 1, size: 5 }).then((v) => ({
          total: v.counts.card + v.counts.register + v.counts.recheck,
          counts: { card: v.counts.card, register: v.counts.register, no_card: v.counts.no_card, recheck: v.counts.recheck, duplicates: v.counts.duplicates },
          items: v.items.map((i) => ({ id: i.id, name: i.name, business: i.business, stage: i.stage, waitingSince: i.waitingSince })),
        }))
      : null,
    can(admin, "customers:read") ? moneyItems(now).then((items) => section(items, done, pages.payments)) : null,
    can(admin, "towns:read") ? foundingItems(now).then((items) => section(items, done, pages.founding)) : null,
    recentlyHandled(),
  ]);
  return { reports, verification, payments, founding, handled };
}

const KIND_PERMISSION: Record<string, AdminPermission> = {
  report: "customers:read",
  payment: "customers:read",
  refund: "customers:read",
  cancel: "customers:read",
  reservation_ending: "towns:read",
  reservation_new: "towns:read",
  spot_ending: "towns:read",
  spot_released: "towns:read",
};

export async function resolveInboxItem(admin: AdminPrincipal, key: string, note: string | null, now = new Date()) {
  const kind = key.split(":")[0]!;
  const needs = KIND_PERMISSION[kind];
  if (!needs || !can(admin, needs)) throw notFound("That item isn't in your inbox.");
  const id = key.slice(kind.length + 1);
  const items =
    kind === "report"
      ? await reportItems(now, { id })
      : kind === "payment"
        ? await paymentItems(now)
        : kind === "refund" || kind === "cancel"
          ? await refundItems(now, { id })
          : await foundingItems(now);
  const item = items.find((i) => i.key === key);
  if (!item) throw notFound("That item isn't waiting any more.");
  await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`inbox:${key}`}))`;
    const already = await tx.event.findFirst({ where: { name: "inbox_item_resolved", meta: { path: ["key"], equals: key } }, select: { id: true } });
    if (already) throw conflict("Someone has already marked this as handled.");
    await adminEvent(
      admin,
      "inbox_item_resolved",
      {
        key,
        title: [item.title, item.customer?.name ?? item.engineer?.name].filter(Boolean).join(": "),
        ...(note ? { note } : {}),
        ...(item.customer ? { customerId: item.customer.id } : {}),
        ...(item.engineer ? { engineerId: item.engineer.id } : {}),
      },
      tx,
    );
  });
  return { key, resolved: true as const };
}
