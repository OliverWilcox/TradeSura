import { prisma } from "@/lib/db";
import { notFound } from "@/lib/admin-api/route";
import { maskEmail, maskPhone } from "@/lib/admin/mask";
import { poundsLabel } from "@/lib/billing-interval";
import { hideLinkCodes } from "@/lib/email";

export type NoticeChannel = "email" | "sms" | "screen" | "stripe";
export type NoticeStatus = "sent" | "delivered" | "failed" | "not_sent" | "recorded";
export type NoticeActor = "customer" | "engineer" | "admin" | "system";

export type Notice = {
  id: string;
  at: string;
  type: string;
  title: string;
  channel: NoticeChannel | null;
  status: NoticeStatus;
  to: string | null;
  subject: string | null;
  body: string | null;
  detail: string | null;
  planRef: string | null;
  actor: NoticeActor;
  derived: boolean;
};

const EMAIL_TITLES: Record<string, string> = {
  plan_welcome: "Plan confirmation and plan document",
  price_review: "Price change notice",
  rating_request: "Review request",
  payment_failed: "Failed payment notice",
  refund: "Refund confirmation",
  installer_left: "Engineer leaving notice",
  renewal_notice: "Yearly renewal notice",
  cancellation_confirmed: "Cancellation confirmation",
  trustpilot_invite: "Trustpilot review invite",
};

const TEXT_KINDS: [string, string][] = [
  ["welcome:", "Welcome text"],
  ["nudge:", "Offer follow-up text"],
  ["svc:", "Service reminder text"],
  ["winback:", "Win-back text"],
  ["rescue:", "Failed payment text"],
  ["leaves:", "Engineer leaving text"],
];

export function textTitle(cancelKey: string | null, body: string): string {
  const hit = cancelKey ? TEXT_KINDS.find(([prefix]) => cancelKey.startsWith(prefix)) : undefined;
  if (hit) return hit[1];
  if (/renews on/i.test(body)) return "Yearly renewal notice text";
  if (/price review/i.test(body)) return "Price change notice text";
  if (/sign up here/i.test(body)) return "Plan offer text";
  return "Text";
}

const REASON_LABELS: Record<string, string> = {
  too_expensive: "Too expensive",
  moving: "Moving house",
  not_using: "Not using it",
  unhappy: "Unhappy with the service",
  other: "Other",
};

const SOURCE_ACTOR: Record<string, NoticeActor> = { customer: "customer", engineer_logged: "engineer" };

const londonDate = (d: Date | string) =>
  new Date(d).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "Europe/London" });

type Meta = Record<string, unknown>;
const metaOf = (m: unknown): Meta => (m && typeof m === "object" ? (m as Meta) : {});
const str = (m: Meta, k: string) => (typeof m[k] === "string" ? (m[k] as string) : null);
const num = (m: Meta, k: string) => (typeof m[k] === "number" ? (m[k] as number) : null);

const EVENT_NAMES = [
  "cooling_off_started",
  "cancellation_request_received",
  "cancellation_failed",
  "cancellation_end_date_confirmed",
  "plan_cancelled",
  "plan_cancel_undone",
  "cooling_off_refund",
  "cooling_off_refund_failed",
  "yearly_refund",
  "yearly_renewal_notice",
  "problem_reported",
  "safety_complaint",
] as const;

export async function customerNotices(id: string): Promise<Notice[]> {
  const c = await prisma.customer.findFirst({
    where: { id, engineer: { deletedAt: null } },
    select: {
      id: true,
      plans: {
        select: {
          id: true,
          ref: true,
          activatedAt: true,
          coolingOffEndsAt: true,
          termsVersion: true,
          termsAgreedAt: true,
          cancelEffectiveAt: true,
          cancelledAt: true,
          cancellations: { select: { id: true, reason: true, source: true, createdAt: true } },
          priceReviews: { select: { id: true, oldPence: true, newPence: true, noticeSentAt: true, effectiveAt: true } },
        },
      },
    },
  });
  if (!c) throw notFound("There's no customer with that ID.");
  const planIds = c.plans.map((p) => p.id);
  const refOf = new Map(c.plans.map((p) => [p.id, p.ref]));
  const [emails, texts, events] = await Promise.all([
    prisma.outboundEmail.findMany({ where: { customerId: id }, orderBy: { createdAt: "desc" }, take: 1000 }),
    prisma.outboundSms.findMany({
      where: { customerId: id, OR: [{ sentAt: { not: null } }, { failedAt: { not: null } }] },
      orderBy: { sendAfter: "desc" },
      take: 1000,
    }),
    prisma.event.findMany({
      where: {
        name: { in: [...EVENT_NAMES] },
        OR: [{ meta: { path: ["customerId"], equals: id } }, { actorType: "CUSTOMER", actorId: id }, ...planIds.map((pid) => ({ meta: { path: ["planId"], equals: pid } }))],
      },
      orderBy: { ts: "desc" },
      take: 1000,
    }),
  ]);

  const out: Notice[] = [];
  const base = { to: null, subject: null, body: null, detail: null, planRef: null, derived: false } as const;

  for (const e of emails) {
    out.push({
      ...base,
      id: `email:${e.id}`,
      at: e.createdAt.toISOString(),
      type: `email_${e.kind}`,
      title: EMAIL_TITLES[e.kind] ?? "Email",
      channel: "email",
      status: e.status === "sent" ? "sent" : e.status === "failed" ? "failed" : "not_sent",
      to: maskEmail(e.toEmail),
      subject: e.subject,
      body: hideLinkCodes(e.body),
      detail: e.status === "not_configured" ? "Email wasn't set up, so it wasn't sent." : e.error,
      planRef: e.planId ? (refOf.get(e.planId) ?? null) : null,
      actor: "system",
    });
  }

  for (const t of texts) {
    out.push({
      ...base,
      id: `text:${t.id}`,
      at: (t.sentAt ?? t.failedAt ?? t.sendAfter).toISOString(),
      type: "text",
      title: textTitle(t.cancelKey, t.body),
      channel: "sms",
      status: t.failedAt ? "failed" : t.deliveredAt ? "delivered" : "sent",
      to: maskPhone(t.toPhone),
      body: hideLinkCodes(t.body),
      detail: t.failedAt ? (t.failureReason ? `Not delivered: ${t.failureReason}` : "Not delivered") : null,
      planRef: planRefFromKey(t.cancelKey, refOf),
      actor: "system",
    });
  }

  const recorded = new Set<string>();
  for (const ev of events) {
    const m = metaOf(ev.meta);
    const planId = str(m, "planId");
    const planRef = planId ? (refOf.get(planId) ?? str(m, "ref")) : str(m, "ref");
    const at = ev.ts.toISOString();
    const n = { ...base, id: `event:${ev.id}`, at, planRef };
    if (planId) recorded.add(`${ev.name}:${planId}`);
    switch (ev.name) {
      case "cooling_off_started": {
        const endsAt = str(m, "endsAt");
        out.push({ ...n, type: ev.name, title: "Direct Debit set up: cooling-off started", channel: "screen", status: "recorded", detail: endsAt ? `Cooling-off ends on ${londonDate(endsAt)}` : null, actor: "customer" });
        break;
      }
      case "cancellation_failed":
        out.push({
          ...n,
          type: ev.name,
          title: "Cancellation didn't go through",
          channel: str(m, "source") === "customer" ? "screen" : null,
          status: "failed",
          detail: "The payment provider didn't answer, so the plan wasn't cancelled. They were asked to try again.",
          actor: SOURCE_ACTOR[str(m, "source") ?? ""] ?? "customer",
        });
        break;
      case "plan_cancel_undone":
        out.push({
          ...n,
          type: ev.name,
          title: "Cancellation undone",
          channel: str(m, "by") === "customer" ? "screen" : null,
          status: "recorded",
          detail: "The plan carries on as before",
          actor: str(m, "by") === "engineer" ? "engineer" : "customer",
        });
        break;
      case "cooling_off_refund_failed": {
        const amount = num(m, "amountPence");
        out.push({
          ...n,
          type: ev.name,
          title: "Cooling-off refund failed",
          channel: "stripe",
          status: "failed",
          detail: amount ? `${poundsLabel(amount)} not refunded: to be refunded by hand` : "The payment couldn't be checked: refund by hand if one was taken",
          actor: "system",
        });
        break;
      }
      case "cancellation_request_received":
        out.push({ ...n, type: ev.name, title: "Cancellation request received", channel: str(m, "source") === "customer" ? "screen" : null, status: "recorded", detail: reasonLine(str(m, "reasonCode")), actor: SOURCE_ACTOR[str(m, "source") ?? ""] ?? "customer" });
        break;
      case "cancellation_end_date_confirmed": {
        const effectiveAt = str(m, "effectiveAt");
        const channel = str(m, "channel");
        const refund = num(m, "refundPence");
        const ends = m.endedNow ? "Ended at once, inside the 14-day cooling-off period" : effectiveAt ? `Ends on ${londonDate(effectiveAt)}` : null;
        out.push({
          ...n,
          type: ev.name,
          title: "End date confirmed",
          channel: channel === "email" ? "email" : channel === "screen" ? "screen" : null,
          status: channel ? "sent" : "not_sent",
          detail:
            [
              ends,
              refund ? `Refund due: ${poundsLabel(refund)}` : null,
              m.refundFailed ? "The cooling-off refund failed and is to be made by hand" : null,
              channel ? null : "No email address, so no confirmation went to them",
            ]
              .filter(Boolean)
              .join(". ") || null,
          actor: "system",
        });
        break;
      }
      case "plan_cancelled": {
        const reason = str(m, "reason");
        out.push({
          ...n,
          type: ev.name,
          title: "Plan cancelled",
          channel: null,
          status: "recorded",
          detail: reason === "end_of_paid_period" ? "Reached its end date" : reason === "subscription_deleted" ? "Ended at Stripe" : reason === "unpaid" ? "Ended unpaid" : reasonLine(str(m, "reasonCode")),
          actor: ev.actorType === "CUSTOMER" ? "customer" : ev.actorType === "ENGINEER" ? "engineer" : ev.actorType === "ADMIN" ? "admin" : "system",
        });
        break;
      }
      case "cooling_off_refund":
      case "yearly_refund": {
        const amount = num(m, "amountPence");
        const months = num(m, "unusedMonths");
        out.push({
          ...n,
          type: ev.name,
          title: ev.name === "cooling_off_refund" ? "Cooling-off refund" : "Yearly refund",
          channel: "stripe",
          status: "recorded",
          detail: [amount !== null ? `${poundsLabel(amount)} refunded` : null, months ? `${months} unused month${months === 1 ? "" : "s"}` : null].filter(Boolean).join(", ") || null,
          actor: "system",
        });
        break;
      }
      case "yearly_renewal_notice": {
        const renewsOn = str(m, "renewsOn");
        out.push({ ...n, type: ev.name, title: "Yearly renewal notice sent", channel: null, status: "sent", detail: renewsOn ? `Renews on ${londonDate(renewsOn)}` : null, actor: "system" });
        break;
      }
      case "problem_reported":
      case "safety_complaint":
        out.push({
          ...n,
          type: ev.name,
          title: ev.name === "safety_complaint" ? "Safety complaint" : "Problem reported",
          channel: ev.actorType === "ADMIN" ? null : "screen",
          status: "recorded",
          body: str(m, ev.name === "safety_complaint" ? "reason" : "message"),
          detail: m.emergency ? "Gas emergency wording: shown the 0800 111 999 advice" : null,
          actor: ev.actorType === "ADMIN" ? "admin" : "customer",
        });
        break;
    }
  }

  for (const p of c.plans) {
    if (p.termsAgreedAt) {
      out.push({ ...base, id: `plan:${p.id}:terms`, at: p.termsAgreedAt.toISOString(), type: "terms_agreed", title: "Agreed to the plan terms", channel: "screen", status: "recorded", detail: p.termsVersion ? `Terms version ${p.termsVersion}` : "Version not recorded", planRef: p.ref, actor: "customer", derived: true });
    }
    if (p.activatedAt && !recorded.has(`cooling_off_started:${p.id}`)) {
      out.push({
        ...base,
        id: `plan:${p.id}:cooling_off`,
        at: p.activatedAt.toISOString(),
        type: "cooling_off_started",
        title: "Direct Debit set up: cooling-off started",
        channel: "screen",
        status: "recorded",
        detail: p.coolingOffEndsAt ? `Cooling-off ends on ${londonDate(p.coolingOffEndsAt)}` : null,
        planRef: p.ref,
        actor: "customer",
        derived: true,
      });
    }
    for (const r of p.priceReviews) {
      out.push({
        ...base,
        id: `price:${r.id}`,
        at: r.noticeSentAt.toISOString(),
        type: "price_review_notice",
        title: "Price change notice sent",
        channel: null,
        status: "sent",
        detail: `${poundsLabel(r.oldPence)} to ${poundsLabel(r.newPence)} a month from ${londonDate(r.effectiveAt)}`,
        planRef: p.ref,
        actor: "engineer",
        derived: true,
      });
    }
    if (!recorded.has(`cancellation_request_received:${p.id}`)) {
      for (const x of p.cancellations) {
        out.push({ ...base, id: `cancel:${x.id}`, at: x.createdAt.toISOString(), type: "cancellation_request_received", title: "Cancellation request received", channel: x.source === "customer" ? "screen" : null, status: "recorded", detail: reasonLine(x.reason), planRef: p.ref, actor: SOURCE_ACTOR[x.source] ?? "customer", derived: true });
      }
    }
    const endAt = p.cancelEffectiveAt ?? p.cancelledAt;
    if (endAt && p.cancellations.length && !recorded.has(`cancellation_end_date_confirmed:${p.id}`)) {
      const at = p.cancellations.map((x) => x.createdAt).sort((a, b) => b.getTime() - a.getTime())[0]!;
      out.push({ ...base, id: `plan:${p.id}:end_date`, at: new Date(at.getTime() + 1).toISOString(), type: "cancellation_end_date_confirmed", title: "End date set", channel: null, status: "recorded", detail: `Ends on ${londonDate(endAt)}`, planRef: p.ref, actor: "system", derived: true });
    }
  }

  return out.sort((a, b) => b.at.localeCompare(a.at) || a.id.localeCompare(b.id));
}

function reasonLine(code: string | null): string | null {
  if (!code) return null;
  return `Reason: ${REASON_LABELS[code] ?? code}`;
}

function planRefFromKey(cancelKey: string | null, refs: Map<string, string>): string | null {
  if (!cancelKey) return null;
  const id = cancelKey.split(":").find((part) => refs.has(part));
  return id ? refs.get(id)! : null;
}

export async function customerNoticesPage(id: string, q: { page: number; size: number }) {
  const all = await customerNotices(id);
  return { items: all.slice((q.page - 1) * q.size, q.page * q.size), page: q.page, size: q.size, total: all.length };
}

export async function* exportCustomerNotices(id: string, batch = 200) {
  const all = await customerNotices(id);
  for (let i = 0; i < all.length; i += batch) yield all.slice(i, i + batch);
}
