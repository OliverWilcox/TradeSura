import { prisma } from "@/lib/db";
import { Prisma } from "@/lib/generated/prisma/client";
import { displayName } from "@/lib/engineer";
import { likeTerm } from "@/lib/admin-api/db";
import { adminEvent } from "@/lib/admin-api/audit";
import { conflict, notFound } from "@/lib/admin-api/route";
import type { AdminPrincipal } from "@/lib/admin-api/token";
import { averageStars, isLowRating, removeRating } from "@/lib/ratings";
import { trustpilotInviteOf } from "@/lib/trustpilot";

const live = { deletedAt: null } satisfies Prisma.EngineerWhereInput;

const SOURCE_LABEL: Record<string, "service" | "offer"> = { service: "service", offer: "offer" };

export async function engineerReviews(engineerId: string) {
  const e = await prisma.engineer.findFirst({ where: { id: engineerId, ...live }, select: { id: true, gasSafeVerifiedAt: true } });
  if (!e) throw notFound("There's no engineer with that ID.");
  const [rows, awaiting, trustpilot] = await Promise.all([
    prisma.rating.findMany({
      where: { engineerId, ratedAt: { not: null } },
      orderBy: { ratedAt: "desc" },
      select: {
        id: true,
        stars: true,
        comment: true,
        customerName: true,
        source: true,
        ratedAt: true,
        reply: true,
        repliedAt: true,
        removedAt: true,
        removedReason: true,
        reportedAt: true,
        reportReason: true,
        reportedBy: true,
        reportedByName: true,
        reviewedAt: true,
        heldAt: true,
        heldReason: true,
        plan: { select: { ref: true, tier: { select: { name: true } } } },
      },
    }),
    prisma.rating.count({ where: { engineerId, ratedAt: null } }),
    trustpilotInviteOf(engineerId, e.gasSafeVerifiedAt),
  ]);
  const published = rows.filter((r) => !r.removedAt && !r.heldAt && r.stars !== null);
  return {
    items: rows.map((r) => ({
      id: r.id,
      stars: r.stars ?? 0,
      low: r.stars !== null && isLowRating(r.stars),
      comment: r.comment,
      customer: r.customerName ?? "A customer",
      source: SOURCE_LABEL[r.source] ?? "service",
      plan: r.plan ? { ref: r.plan.ref, name: r.plan.tier?.name ?? null } : null,
      ratedAt: r.ratedAt!.toISOString(),
      reply: r.reply ? { text: r.reply, at: r.repliedAt?.toISOString() ?? null } : null,
      removed: r.removedAt ? { at: r.removedAt.toISOString(), reason: r.removedReason } : null,
      held: r.heldAt && !r.removedAt ? { at: r.heldAt.toISOString(), reason: r.heldReason } : null,
      report: r.reportedAt && !r.reviewedAt && !r.removedAt ? { at: r.reportedAt.toISOString(), reason: r.reportReason, by: r.reportedBy, byName: r.reportedByName } : null,
    })),
    summary: {
      published: published.length,
      average: averageStars(published.map((r) => r.stars!)),
      removed: rows.filter((r) => r.removedAt).length,
      held: rows.filter((r) => r.heldAt && !r.removedAt).length,
      awaiting,
    },
    trustpilot,
  };
}

export type EngineerReviews = Awaited<ReturnType<typeof engineerReviews>>;

export async function reportReview(admin: AdminPrincipal, engineerId: string, ratingId: string, reason: string) {
  const rating = await prisma.rating.findFirst({ where: { id: ratingId, engineerId, ratedAt: { not: null } }, select: { id: true, stars: true, removedAt: true } });
  if (!rating) throw notFound("There's no review with that ID on this engineer.");
  if (rating.removedAt) throw conflict("This review was already removed.");
  const result = await removeRating(ratingId, reason, `${admin.name} (admin)`);
  if (!result.ok) throw conflict(result.error);
  await adminEvent(admin, "review_reported", { engineerId, ratingId, stars: rating.stars, reason });
  return { id: ratingId, removed: true as const };
}

export type ReviewTab = "reported" | "held" | "removed" | "all";

export const REVIEW_TAB_WHERE: Record<ReviewTab, Prisma.RatingWhereInput> = {
  reported: { reportedAt: { not: null }, reviewedAt: null, removedAt: null, heldAt: null },
  held: { heldAt: { not: null }, removedAt: null },
  removed: { removedAt: { not: null } },
  all: {},
};

const REVIEW_SELECT = {
  id: true,
  stars: true,
  comment: true,
  customerName: true,
  source: true,
  ratedAt: true,
  reply: true,
  repliedAt: true,
  removedAt: true,
  removedReason: true,
  reportedAt: true,
  reportReason: true,
  reportedBy: true,
  reportedByName: true,
  heldAt: true,
  heldReason: true,
  heldByName: true,
  reviewedAt: true,
  reviewedByName: true,
  engineer: { select: { id: true, tradingName: true, legalName: true, slug: true } },
  plan: { select: { ref: true, customerId: true, tier: { select: { name: true } } } },
} satisfies Prisma.RatingSelect;

type ReviewRow = Prisma.RatingGetPayload<{ select: typeof REVIEW_SELECT }>;

function reviewItem(r: ReviewRow) {
  const state = r.removedAt ? ("removed" as const) : r.heldAt ? ("held" as const) : r.reportedAt && !r.reviewedAt ? ("reported" as const) : ("published" as const);
  return {
    id: r.id,
    state,
    stars: r.stars ?? 0,
    low: r.stars !== null && isLowRating(r.stars),
    comment: r.comment,
    customer: { name: r.customerName ?? "A customer", id: r.plan?.customerId ?? null },
    engineer: { id: r.engineer.id, business: displayName(r.engineer) },
    source: SOURCE_LABEL[r.source] ?? "service",
    plan: r.plan ? { ref: r.plan.ref, name: r.plan.tier?.name ?? null } : null,
    ratedAt: r.ratedAt!.toISOString(),
    reply: r.reply ? { text: r.reply, at: r.repliedAt?.toISOString() ?? null } : null,
    report: r.reportedAt ? { at: r.reportedAt.toISOString(), reason: r.reportReason, by: r.reportedBy, byName: r.reportedByName } : null,
    held: r.heldAt ? { at: r.heldAt.toISOString(), reason: r.heldReason, by: r.heldByName } : null,
    reviewed: r.reviewedAt ? { at: r.reviewedAt.toISOString(), by: r.reviewedByName } : null,
    removed: r.removedAt ? { at: r.removedAt.toISOString(), reason: r.removedReason } : null,
  };
}

function reviewSearch(term: string | undefined): Prisma.RatingWhereInput {
  const t = term?.trim();
  if (!t) return {};
  const contains = { contains: likeTerm(t), mode: "insensitive" as const };
  return {
    OR: [
      { comment: contains },
      { customerName: contains },
      { engineer: { OR: [{ tradingName: contains }, { legalName: contains }] } },
      { plan: { ref: { equals: t.toUpperCase() } } },
    ],
  };
}

export async function listReviews(q: { tab: ReviewTab; q?: string; page: number; size: number }) {
  const base: Prisma.RatingWhereInput = { ratedAt: { not: null }, engineer: live };
  const where = { AND: [base, REVIEW_TAB_WHERE[q.tab], reviewSearch(q.q)] };
  const [rows, total, reported, held, removed, all] = await Promise.all([
    prisma.rating.findMany({
      where,
      orderBy: q.tab === "reported" ? [{ reportedAt: "asc" }, { id: "asc" }] : q.tab === "held" ? [{ heldAt: "asc" }, { id: "asc" }] : q.tab === "removed" ? [{ removedAt: "desc" }, { id: "asc" }] : [{ ratedAt: "desc" }, { id: "asc" }],
      skip: (q.page - 1) * q.size,
      take: q.size,
      select: REVIEW_SELECT,
    }),
    prisma.rating.count({ where }),
    prisma.rating.count({ where: { AND: [base, REVIEW_TAB_WHERE.reported] } }),
    prisma.rating.count({ where: { AND: [base, REVIEW_TAB_WHERE.held] } }),
    prisma.rating.count({ where: { AND: [base, REVIEW_TAB_WHERE.removed] } }),
    prisma.rating.count({ where: base }),
  ]);
  return { items: rows.map(reviewItem), page: q.page, size: q.size, total, counts: { reported, held, removed, all } };
}

async function loadReview(ratingId: string) {
  const r = await prisma.rating.findFirst({ where: { id: ratingId, ratedAt: { not: null }, engineer: live }, select: REVIEW_SELECT });
  if (!r) throw notFound("There's no review with that ID.");
  return r;
}

const OPEN_REPORT: Prisma.RatingWhereInput = { reportedAt: { not: null }, reviewedAt: null };

async function changeReview(ratingId: string, when: Prisma.RatingWhereInput, data: Prisma.RatingUpdateManyMutationInput, refused: string) {
  const { count } = await prisma.rating.updateMany({ where: { AND: [{ id: ratingId, removedAt: null }, when] }, data });
  if (count === 0) {
    const now = await prisma.rating.findUnique({ where: { id: ratingId }, select: { removedAt: true } });
    throw conflict(now?.removedAt ? "This review was already removed." : refused);
  }
  return reviewItem(await prisma.rating.findUniqueOrThrow({ where: { id: ratingId }, select: REVIEW_SELECT }));
}

export async function flagReview(admin: AdminPrincipal, ratingId: string, reason: string) {
  const r = await loadReview(ratingId);
  if (r.removedAt) throw conflict("This review was already removed.");
  const item = await changeReview(
    ratingId,
    { NOT: OPEN_REPORT },
    { reportedAt: new Date(), reportReason: reason, reportedBy: "admin", reportedByName: admin.name, reviewedAt: null, reviewedByName: null },
    "This review is already reported.",
  );
  await adminEvent(admin, "review_flagged", { engineerId: r.engineer.id, ratingId, reason });
  return item;
}

export async function holdReview(admin: AdminPrincipal, ratingId: string, reason: string) {
  const r = await loadReview(ratingId);
  if (r.removedAt) throw conflict("This review was already removed.");
  if (r.heldAt) throw conflict("This review is already held.");
  const reported = Boolean(r.reportedAt && !r.reviewedAt);
  const item = await changeReview(
    ratingId,
    reported ? { heldAt: null, ...OPEN_REPORT } : { heldAt: null, NOT: OPEN_REPORT },
    {
      heldAt: new Date(),
      heldReason: reason,
      heldByName: admin.name,
      ...(reported ? {} : { reportedAt: new Date(), reportReason: reason, reportedBy: "admin", reportedByName: admin.name, reviewedAt: null, reviewedByName: null }),
    },
    "This review changed while you were looking at it. Open it again.",
  );
  await adminEvent(admin, "review_held", { engineerId: r.engineer.id, ratingId, stars: r.stars, reason });
  return item;
}

export async function keepReview(admin: AdminPrincipal, ratingId: string, note: string) {
  const r = await loadReview(ratingId);
  if (r.removedAt) throw conflict("This review was already removed.");
  if (!r.heldAt && !(r.reportedAt && !r.reviewedAt)) throw conflict("This review isn't reported or held.");
  const item = await changeReview(
    ratingId,
    { OR: [{ heldAt: { not: null } }, OPEN_REPORT] },
    { heldAt: null, heldReason: null, heldByName: null, reviewedAt: new Date(), reviewedByName: admin.name },
    "This review isn't reported or held.",
  );
  await adminEvent(admin, "review_kept", { engineerId: r.engineer.id, ratingId, stars: r.stars, reason: note, wasHeld: Boolean(r.heldAt) });
  return item;
}

export async function removeReview(admin: AdminPrincipal, ratingId: string, reason: string) {
  const r = await loadReview(ratingId);
  if (r.removedAt) throw conflict("This review was already removed.");
  const result = await removeRating(ratingId, reason, `${admin.name} (admin)`);
  if (!result.ok) throw conflict(result.error);
  const updated = await prisma.rating.update({ where: { id: ratingId }, data: { reviewedAt: new Date(), reviewedByName: admin.name }, select: REVIEW_SELECT });
  await adminEvent(admin, "review_reported", { engineerId: r.engineer.id, ratingId, stars: r.stars, reason, via: "reviews" });
  return reviewItem(updated);
}
