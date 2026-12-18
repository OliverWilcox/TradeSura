import { prisma } from "@/lib/db";
import type { Prisma } from "@/lib/generated/prisma/client";
import { displayName } from "@/lib/engineer";
import { likeTerm } from "@/lib/admin-api/db";
import { isLive, testMarks } from "@/lib/admin/metrics";
import { REFERRAL_FIRST_YEAR_MONTHS, REFERRAL_FIRST_YEAR_PERCENT, REFERRAL_LIFETIME_PERCENT } from "@/lib/referral";

export const REFERRAL_RULES = { firstYearPercent: REFERRAL_FIRST_YEAR_PERCENT, lifetimePercent: REFERRAL_LIFETIME_PERCENT, firstYearMonths: REFERRAL_FIRST_YEAR_MONTHS };

const NAME = { id: true, tradingName: true, legalName: true, slug: true } as const;

export type ReferrerRow = {
  id: string;
  business: string;
  code: string | null;
  referred: number;
  referredLive: number;
  earnedPence: number;
  paidPence: number;
  owedPence: number;
  lastEarnedAt: string | null;
  payoutsEnabled: boolean;
};

function search(term: string | undefined): Prisma.EngineerWhereInput {
  const t = term?.trim();
  if (!t) return {};
  const contains = { contains: likeTerm(t), mode: "insensitive" as const };
  return { OR: [{ tradingName: contains }, { legalName: contains }, { referralCode: { equals: t.toUpperCase() } }] };
}

export async function listReferrers(q: { q?: string; page: number; size: number }) {
  const marks = await testMarks();
  const notTest = { id: { notIn: marks.engineers } };
  const [invited, earned] = await Promise.all([
    prisma.engineer.groupBy({ by: ["referrerId"], where: { referrerId: { not: null }, deletedAt: null, ...notTest }, _count: { _all: true } }),
    prisma.referralEarning.groupBy({ by: ["referrerId"], where: { inviteeId: { notIn: marks.engineers } }, _sum: { amountPence: true }, _max: { createdAt: true } }),
  ]);
  const ids = [...new Set([...invited.map((r) => r.referrerId!), ...earned.map((r) => r.referrerId)])].filter((id) => !marks.engineers.includes(id));
  const referrers = ids.length
    ? await prisma.engineer.findMany({ where: { AND: [{ id: { in: ids } }, search(q.q)] }, select: { ...NAME, referralCode: true, stripePayoutsEnabled: true, deletedAt: true } })
    : [];
  const shownIds = referrers.map((r) => r.id);
  const [paid, invitees] = await Promise.all([
    shownIds.length
      ? prisma.referralEarning.groupBy({ by: ["referrerId"], where: { referrerId: { in: shownIds }, inviteeId: { notIn: marks.engineers }, transferId: { not: null } }, _sum: { amountPence: true } })
      : [],
    shownIds.length
      ? prisma.engineer.findMany({
          where: { referrerId: { in: shownIds }, deletedAt: null, ...notTest },
          select: { referrerId: true, gasSafeVerifiedAt: true, gasSafeCardReadId: true, deletedAt: true, bannedAt: true, pausedAt: true, leftAt: true },
        })
      : [],
  ]);
  const invitedOf = new Map(invited.map((r) => [r.referrerId!, r._count._all]));
  const earnedOf = new Map(earned.map((r) => [r.referrerId, { pence: r._sum.amountPence ?? 0, last: r._max.createdAt }]));
  const paidOf = new Map(paid.map((r) => [r.referrerId, r._sum.amountPence ?? 0]));
  const liveOf = new Map<string, number>();
  for (const i of invitees) if (isLive(i)) liveOf.set(i.referrerId!, (liveOf.get(i.referrerId!) ?? 0) + 1);
  const rows: ReferrerRow[] = referrers
    .map((r) => {
      const earnedPence = earnedOf.get(r.id)?.pence ?? 0;
      const paidPence = paidOf.get(r.id) ?? 0;
      return {
        id: r.id,
        business: r.deletedAt ? "Deleted engineer" : displayName(r),
        code: r.referralCode,
        referred: invitedOf.get(r.id) ?? 0,
        referredLive: liveOf.get(r.id) ?? 0,
        earnedPence,
        paidPence,
        owedPence: earnedPence - paidPence,
        lastEarnedAt: earnedOf.get(r.id)?.last?.toISOString() ?? null,
        payoutsEnabled: r.stripePayoutsEnabled,
      };
    })
    .sort((a, b) => b.earnedPence - a.earnedPence || b.referred - a.referred || a.business.localeCompare(b.business, "en-GB"));
  const totals = rows.reduce(
    (t, r) => ({ referrers: t.referrers + 1, referred: t.referred + r.referred, earnedPence: t.earnedPence + r.earnedPence, paidPence: t.paidPence + r.paidPence, owedPence: t.owedPence + r.owedPence }),
    { referrers: 0, referred: 0, earnedPence: 0, paidPence: 0, owedPence: 0 },
  );
  return { items: rows.slice((q.page - 1) * q.size, q.page * q.size), page: q.page, size: q.size, total: rows.length, totals, rules: REFERRAL_RULES };
}

export async function listReferralPayouts(q: { status?: "paid" | "owed" | "reversed"; page: number; size: number }) {
  const marks = await testMarks();
  const where: Prisma.ReferralEarningWhereInput = {
    referrerId: { notIn: marks.engineers },
    inviteeId: { notIn: marks.engineers },
    ...(q.status === "paid"
      ? { transferId: { not: null }, reversedAt: null }
      : q.status === "owed"
        ? { transferId: null, reversedAt: null }
        : q.status === "reversed"
          ? { reversedAt: { not: null } }
          : {}),
  };
  const [rows, total] = await Promise.all([
    prisma.referralEarning.findMany({
      where,
      orderBy: [{ createdAt: "desc" }, { id: "asc" }],
      skip: (q.page - 1) * q.size,
      take: q.size,
      select: {
        id: true,
        invoiceId: true,
        feePence: true,
        ratePercent: true,
        amountPence: true,
        transferId: true,
        createdAt: true,
        reversedAt: true,
        reversedPence: true,
        reversalId: true,
        referrer: { select: { ...NAME, stripePayoutsEnabled: true, deletedAt: true } },
        invitee: { select: { ...NAME, deletedAt: true } },
      },
    }),
    prisma.referralEarning.count({ where }),
  ]);
  return {
    items: rows.map((r) => ({
      id: r.id,
      at: r.createdAt.toISOString(),
      referrer: { id: r.referrer.id, business: r.referrer.deletedAt ? "Deleted engineer" : displayName(r.referrer) },
      invitee: { id: r.invitee.id, business: r.invitee.deletedAt ? "Deleted engineer" : displayName(r.invitee) },
      invoiceId: r.invoiceId,
      feePence: r.feePence,
      ratePercent: r.ratePercent,
      amountPence: r.amountPence,
      transferId: r.transferId,
      status: r.reversedAt ? ("reversed" as const) : r.transferId ? ("paid" as const) : ("owed" as const),
      owedBecause: r.reversedAt || r.transferId ? null : r.referrer.stripePayoutsEnabled ? ("transfer_failed" as const) : ("payouts_off" as const),
      reversed: r.reversedAt ? { at: r.reversedAt.toISOString(), amountPence: r.reversedPence ?? 0, takenBack: Boolean(r.reversalId) } : null,
    })),
    page: q.page,
    size: q.size,
    total,
  };
}
