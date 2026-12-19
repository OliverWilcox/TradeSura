import { prisma } from "@/lib/db";
import { claimCodeWhere } from "@/lib/claim";
import { resolvePlanTier } from "@/lib/plan-tier";

// The website's personal pages (TradeSura_Web docs/openapi.yaml, "Personal
// pages"): a letter at /claim/{code} and a plan page at /portal/{token}. The
// website already slows guessers down per visitor (its proxy.ts, 30 tries in
// 10 minutes, the same as lib/claim.ts); a per-IP limit here would count every
// visitor as the website's own server, so there isn't one.

/**
 * A letter, showing only what's printed on it (30 Oct update §1.2): business
 * name and town. One whose recipient opted out (suppressed) still resolves,
 * but isn't personalised, as resolveClaimCode does.
 */
export async function letterByCode(input: string) {
  const row = await prisma.claimCode.findFirst({ where: claimCodeWhere(input), select: { code: true, businessName: true, town: true, suppressedAt: true } });
  if (!row) return null;
  if (row.suppressedAt) return { code: row.code, personalised: false, businessName: null, town: null };
  return { code: row.code, personalised: true, businessName: row.businessName, town: row.town?.trim() || null };
}

export async function letterExists(input: string): Promise<boolean> {
  return Boolean(await prisma.claimCode.findFirst({ where: claimCodeWhere(input), select: { code: true } }));
}

/**
 * The plan at its portal token. The customer's first name only, and none of
 * their contact details or address. agreedTier is the plan as they agreed it
 * (lib/plan-tier.ts resolvePlanTier), not as the engineer has since edited
 * it: its titles already carry the engineer's rates, so clauseRates is empty,
 * and the engineer's own plan lines aren't contract text, so customLabels is
 * too.
 */
export async function planByToken(token: string) {
  const plan = await prisma.plan.findUnique({
    where: { portalToken: token },
    select: {
      ref: true,
      status: true,
      tierId: true,
      priceMonthlyPence: true,
      billingInterval: true,
      activatedAt: true,
      createdAt: true,
      coolingOffEndsAt: true,
      serviceStartsAt: true,
      paymentsCleared: true,
      renewsAt: true,
      cancelEffectiveAt: true,
      pausedUntil: true,
      passportId: true,
      agreedTier: true,
      customer: { select: { firstName: true } },
      engineer: { select: { slug: true } },
      tier: { select: { name: true, isRecommended: true, priceMonthlyPence: true, clauses: { select: { clause: true } } } },
    },
  });
  if (!plan) return null;
  const agreed = resolvePlanTier(plan);
  const price = plan.priceMonthlyPence ?? plan.tier?.priceMonthlyPence ?? null;
  const iso = (d: Date | null) => (d ? d.toISOString() : null);
  return {
    planNumber: plan.ref,
    status: plan.status,
    firstName: plan.customer.firstName,
    engineerSlug: plan.engineer.slug,
    tierId: plan.tierId,
    priceMonthlyPence: price,
    billingInterval: plan.billingInterval === "year" ? "year" : "month",
    joinedAt: (plan.activatedAt ?? plan.createdAt).toISOString(),
    coolingOffEndsAt: iso(plan.coolingOffEndsAt),
    serviceStartsAt: iso(plan.serviceStartsAt),
    paymentsCleared: plan.paymentsCleared,
    nextPaymentAt: iso(plan.renewsAt),
    cancelEffectiveAt: iso(plan.cancelEffectiveAt),
    pausedUntil: iso(plan.pausedUntil),
    agreedTier: agreed
      ? {
          tierId: plan.tierId ?? "",
          name: agreed.name,
          priceMonthlyPence: price ?? 0,
          recommended: agreed.isRecommended,
          customLabels: [],
          clauseRates: {},
          clauses: agreed.clauses.map((c) => ({ code: c.code, title: c.title, note: c.note ?? null, sortOrder: c.sortOrder })),
        }
      : null,
    passportOpen: Boolean(plan.passportId),
  };
}

export async function planExists(token: string): Promise<boolean> {
  return Boolean(await prisma.plan.findUnique({ where: { portalToken: token }, select: { id: true } }));
}
