import { prisma } from "@/lib/db";
import type { Prisma } from "@/lib/generated/prisma/client";
import { isLandlordPlan } from "@/lib/clauses";
import { confirmedQualifications } from "@/lib/plan-rules";
import { COUNTED } from "@/lib/ratings";
import { foundingMemberIds, rankingFacts, spotsLeft, TOP_SPOTS_PER_TOWN } from "@/lib/founding";
import { LISTED_ENGINEER_WHERE } from "@/lib/town";
import { currentSlugFor } from "@/lib/slug";
import { offerBlockedReason } from "@/lib/verification-state";
import { page, pageArgs, type Page } from "@/lib/admin-api/pagination";

// What the homeowner website reads (TradeSura_Web docs/openapi.yaml, "Listing").
// Eligibility stays here, in TradeSura's own rules: who is listed
// (LISTED_ENGINEER_WHERE), which reviews count (COUNTED), Founding Members
// and their places. The website decides how to show it. Nothing private
// leaves: no email, phone, postcode, Gas Safe number, card, Stripe id or
// address, and reviewers' first names only.

const iso = (d: Date | null | undefined) => (d ? d.toISOString() : null);

const ENGINEER_SELECT = {
  id: true,
  slug: true,
  firstName: true,
  tradingName: true,
  legalName: true,
  logoUrl: true,
  town: true,
  townSlug: true,
  serviceArea: true,
  vatRegistered: true,
  gasSafeRegisterCheckedAt: true,
  updatedAt: true,
} satisfies Prisma.EngineerSelect;

type EngineerRow = Prisma.EngineerGetPayload<{ select: typeof ENGINEER_SELECT }>;

/** Live plans in the engineer's order, as lib/plan-slugs.ts reads them, so plan links match. */
const LIVE_TIERS = {
  where: { status: "LIVE" as const },
  orderBy: [{ sortOrder: "asc" as const }, { id: "asc" as const }],
  include: { clauses: { include: { clause: { select: { code: true, title: true, note: true, sortOrder: true } } } } },
};

type TierWithClauses = Prisma.PlanTierGetPayload<{ include: typeof LIVE_TIERS.include }>;

export type RatingSummary = { average: number | null; count: number };

/** Ratings of many engineers at once: average to one decimal place (lib/ratings.ts ratingSummary) and count. */
async function ratingSummaries(engineerIds: string[]): Promise<Map<string, RatingSummary>> {
  const rows = await prisma.rating.groupBy({
    by: ["engineerId"],
    where: { engineerId: { in: engineerIds }, ...COUNTED },
    _avg: { stars: true },
    _count: true,
  });
  const out = new Map(engineerIds.map((id) => [id, { average: null, count: 0 } as RatingSummary]));
  for (const r of rows) {
    out.set(r.engineerId, { average: r._avg.stars == null ? null : Math.round(r._avg.stars * 10) / 10, count: r._count });
  }
  return out;
}

function planSummary(t: TierWithClauses) {
  return {
    tierId: t.id,
    name: t.name,
    priceMonthlyPence: t.priceMonthlyPence,
    landlord: isLandlordPlan(t.clauses.map((c) => c.clause.code)),
  };
}

/** A live plan in full, in the shape the website's toPublicPlans reads. */
function tierOf(t: TierWithClauses) {
  const rates = t.clauseRates && typeof t.clauseRates === "object" && !Array.isArray(t.clauseRates) ? (t.clauseRates as Record<string, unknown>) : {};
  return {
    tierId: t.id,
    name: t.name,
    priceMonthlyPence: t.priceMonthlyPence,
    recommended: t.isRecommended,
    customLabels: t.customLabels,
    clauseRates: Object.fromEntries(Object.entries(rates).filter((e): e is [string, string] => typeof e[1] === "string")),
    clauses: t.clauses
      .map((c) => ({ code: c.clause.code, title: c.clause.title, note: c.clause.note ?? null, sortOrder: c.clause.sortOrder }))
      .sort((a, b) => a.sortOrder - b.sortOrder),
  };
}

/** The facts every listed engineer carries (ListedEngineer in the spec), for a page of them at once. */
async function listedFacts(rows: (EngineerRow & { tiers: TierWithClauses[] })[]) {
  const ids = rows.map((r) => r.id);
  const [founding, ranking, ratings, spots] = await Promise.all([
    foundingMemberIds(ids),
    rankingFacts(ids),
    ratingSummaries(ids),
    prisma.topSpot.findMany({ where: { engineerId: { in: ids }, releasedAt: null }, select: { engineerId: true, townSlug: true, heldFrom: true } }),
  ]);
  return rows.map((e) => ({
    id: e.id,
    slug: e.slug,
    firstName: e.firstName,
    tradingName: e.tradingName ?? "",
    legalName: e.legalName,
    logoUrl: e.logoUrl,
    town: e.town,
    townSlug: e.townSlug,
    serviceArea: e.serviceArea,
    vatRegistered: e.vatRegistered,
    checkedAt: iso(e.gasSafeRegisterCheckedAt),
    founding: founding.has(e.id),
    topSpots: spots.filter((s) => s.engineerId === e.id).map((s) => ({ townSlug: s.townSlug, heldFrom: s.heldFrom.toISOString() })),
    payingCustomers: ranking.get(e.id)?.payingCustomers ?? 0,
    rating: ratings.get(e.id) ?? { average: null, count: 0 },
    lastRatedAt: iso(ranking.get(e.id)?.lastRatedAt),
    plans: e.tiers.map(planSummary),
    updatedAt: e.updatedAt.toISOString(),
  }));
}

export type ListedEngineer = Awaited<ReturnType<typeof listedFacts>>[number];

/** Every listed engineer, a page at a time, in a stable order (by slug). */
export async function listedEngineers(q: { page: number; size: number }): Promise<Page<ListedEngineer>> {
  const where = { ...LISTED_ENGINEER_WHERE, tradingName: { not: null } };
  const [rows, total] = await Promise.all([
    prisma.engineer.findMany({ where, orderBy: { slug: "asc" }, ...pageArgs(q), select: { ...ENGINEER_SELECT, tiers: LIVE_TIERS } }),
    prisma.engineer.count({ where }),
  ]);
  return page(await listedFacts(rows), total, q);
}

// ---------- reviews ----------

const REVIEW_SELECT = {
  id: true,
  stars: true,
  comment: true,
  customerName: true,
  ratedAt: true,
  offerSessionId: true,
  serviceRecord: { select: { kind: true } },
  // A plan isn't tied to one home and a customer can have several: the first
  // home on record (by id), so the answer doesn't change from one call to the next.
  plan: { select: { customer: { select: { properties: { select: { town: true }, orderBy: { id: "asc" as const }, take: 1 } } } } },
} satisfies Prisma.RatingSelect;

type ReviewRow = Prisma.RatingGetPayload<{ select: typeof REVIEW_SELECT }>;

/** "Sarah J." (lib/ratings.ts publicCustomerName) → "Sarah": first names only leave TradeSura. */
export function firstNameOnly(customerName: string | null): string | null {
  const first = customerName?.trim().split(/\s+/)[0];
  return first ? first : null;
}

export type Review = ReturnType<typeof reviewOf>;

/** The visit reason of each at-the-job review (OfferSession has no relation to Rating). */
async function offerReasons(rows: { offerSessionId: string | null }[]): Promise<Map<string, string>> {
  const ids = rows.map((r) => r.offerSessionId).filter((id): id is string => Boolean(id));
  if (!ids.length) return new Map();
  const sessions = await prisma.offerSession.findMany({ where: { id: { in: ids } }, select: { id: true, reason: true } });
  return new Map(sessions.map((o) => [o.id, o.reason]));
}

/** Reviews as the website reads them. */
async function reviewsOf<T extends ReviewRow>(rows: T[]): Promise<(T & { review: Review })[]> {
  const reasons = await offerReasons(rows);
  return rows.map((r) => ({ ...r, review: reviewOf(r, reasons) }));
}

function reviewOf(r: ReviewRow, reasons: Map<string, string>) {
  return {
    id: r.id,
    stars: r.stars!,
    comment: r.comment,
    customerFirstName: firstNameOnly(r.customerName),
    town: r.plan?.customer.properties[0]?.town?.trim() || null,
    ratedAt: r.ratedAt!.toISOString(),
    visit: { serviceKind: r.serviceRecord?.kind ?? null, offerReason: (r.offerSessionId && reasons.get(r.offerSessionId)) || null },
  };
}

const NEWEST_FIRST = [{ ratedAt: "desc" as const }, { id: "asc" as const }];

/** Counted reviews by stars, five first (the profile's bars). */
async function distribution(engineerId: string): Promise<number[]> {
  const rows = await prisma.rating.groupBy({ by: ["stars"], where: { engineerId, ...COUNTED }, _count: true });
  return [5, 4, 3, 2, 1].map((s) => rows.find((r) => r.stars === s)?._count ?? 0);
}

// ---------- one engineer ----------

const GONE_FIELDS = { leftAt: true, deletedAt: true, bannedAt: true, ownerId: true } as const;
const SIGNUP_FIELDS = { gasSafeVerifiedAt: true, pausedAt: true, stripeAccountId: true, stripeChargesEnabled: true } as const;

/**
 * The same two gates /api/p/{slug}/start applies (Review 4): Gas Safe checked,
 * not paused or banned, and payments set up. The embed page hides Join on the
 * first; the website hides its form on either, so nobody fills one in to be
 * turned away.
 */
function takesSignups(e: { gasSafeVerifiedAt: Date | null; pausedAt: Date | null; bannedAt: Date | null; stripeAccountId: string | null; stripeChargesEnabled: boolean }): boolean {
  return !offerBlockedReason(e) && Boolean(e.stripeAccountId) && e.stripeChargesEnabled;
}

export type EngineerAnswer =
  | ({ kind: "engineer"; listed: boolean; takingSignups: boolean; callPhone: string | null; qualifications: string[]; distribution: number[]; tiers: ReturnType<typeof tierOf>[]; latestReviews: Review[] } & ListedEngineer)
  | { kind: "moved"; slug: string }
  | null;

/**
 * The engineer at /{slug}. Listed: the full profile. Not listed yet but
 * trading with live plans: listed false, so the website shows the plans only
 * (plan links work from day one, Review 4). A slug they used to have: moved.
 * Anything else: null (404).
 */
export async function engineerBySlug(slug: string): Promise<EngineerAnswer> {
  const e = await prisma.engineer.findUnique({
    where: { slug },
    select: {
      ...ENGINEER_SELECT,
      enquiryPhone: true,
      showCallButton: true,
      qualificationConfirmations: true,
      ...SIGNUP_FIELDS,
      ...GONE_FIELDS,
      tiers: LIVE_TIERS,
    },
  });
  if (!e) {
    const moved = await currentSlugFor(slug);
    return moved ? { kind: "moved", slug: moved } : null;
  }
  const trading = Boolean(e.tradingName?.trim()) && !e.leftAt && !e.deletedAt && !e.bannedAt && !e.ownerId;
  if (!trading || e.tiers.length === 0) return null;
  const listed = Boolean(await prisma.engineer.findFirst({ where: { id: e.id, ...LISTED_ENGINEER_WHERE }, select: { id: true } }));
  const [facts] = await listedFacts([e]);
  const confirmed = confirmedQualifications(e.qualificationConfirmations);
  const [dist, latest] = listed
    ? await Promise.all([
        distribution(e.id),
        prisma.rating.findMany({ where: { engineerId: e.id, ...COUNTED }, orderBy: NEWEST_FIRST, take: 4, select: REVIEW_SELECT }),
      ])
    : [[0, 0, 0, 0, 0], []];
  return {
    ...facts!,
    kind: "engineer",
    listed,
    takingSignups: takesSignups(e),
    // TradeSura's own rule for the Call button: a number entered and the
    // button not turned off.
    callPhone: listed && e.showCallButton && e.enquiryPhone ? e.enquiryPhone : null,
    qualifications: listed ? Object.keys(confirmed).filter((code) => confirmed[code]) : [],
    distribution: dist,
    tiers: e.tiers.map(tierOf),
    latestReviews: (await reviewsOf(latest)).map((r) => r.review),
  };
}

/** A listed engineer's counted reviews, newest first, with their rating. Null if not listed. */
export async function engineerReviews(slug: string, q: { page: number; size: number }) {
  const e = await prisma.engineer.findFirst({ where: { slug, ...LISTED_ENGINEER_WHERE }, select: { id: true, slug: true } });
  if (!e) return null;
  const where = { engineerId: e.id, ...COUNTED };
  const [rows, total, rating, dist] = await Promise.all([
    prisma.rating.findMany({ where, orderBy: NEWEST_FIRST, ...pageArgs(q), select: REVIEW_SELECT }).then(reviewsOf),
    prisma.rating.count({ where }),
    ratingSummaries([e.id]).then((m) => m.get(e.id)!),
    distribution(e.id),
  ]);
  return { ...page(rows.map((r) => r.review), total, q), slug: e.slug, rating, distribution: dist };
}

/**
 * Home's pool (client, 6 Dec 2026): each listed engineer's newest counted
 * review that has words, whatever its stars, newest first.
 */
export async function latestReviews(limit: number) {
  const where = { ...COUNTED, comment: { not: null }, NOT: { comment: "" }, engineer: LISTED_ENGINEER_WHERE } satisfies Prisma.RatingWhereInput;
  const newest = await prisma.rating.groupBy({
    by: ["engineerId"],
    where,
    _max: { ratedAt: true },
    orderBy: { _max: { ratedAt: "desc" } },
    take: limit,
  });
  const candidates = await prisma.rating.findMany({
    where: { ...where, OR: newest.map((n) => ({ engineerId: n.engineerId, ratedAt: n._max.ratedAt! })) },
    orderBy: NEWEST_FIRST,
    select: { ...REVIEW_SELECT, engineerId: true, engineer: { select: { slug: true, firstName: true, tradingName: true, logoUrl: true } } },
  });
  // One each: two reviews at the very same moment keep the first by id.
  const seen = new Set<string>();
  const rows = await reviewsOf(newest.length ? candidates.filter((r) => !seen.has(r.engineerId) && seen.add(r.engineerId)) : []);
  return {
    items: rows.map((r) => ({
      ...r.review,
      engineer: { slug: r.engineer.slug, firstName: r.engineer.firstName, tradingName: r.engineer.tradingName ?? "", logoUrl: r.engineer.logoUrl },
    })),
  };
}

// ---------- towns ----------

export async function townPages(q: { page: number; size: number }) {
  const [rows, total] = await Promise.all([
    prisma.townPage.findMany({ orderBy: { slug: "asc" }, ...pageArgs(q), select: { slug: true, name: true, heldAt: true } }),
    prisma.townPage.count(),
  ]);
  return page(rows.map((t) => ({ slug: t.slug, name: t.name, held: Boolean(t.heldAt) })), total, q);
}

export async function foundingPlaces(townSlug: string) {
  return { townSlug, placesLeft: await spotsLeft(townSlug), perTown: TOP_SPOTS_PER_TOWN };
}
