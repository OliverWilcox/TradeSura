import { NextResponse } from "next/server";
import { timingSafeEqual } from "node:crypto";
import { getEngineerId } from "@/lib/auth";
import { flushSmsQueue } from "@/lib/sms";
import { nudgeBehindGoals } from "@/lib/grow";
import { queueServiceReminders } from "@/lib/reminders";
import { applyDuePriceReviews } from "@/lib/price-review";
import { endUnpaidPlans, resumeDuePausedPlans } from "@/lib/plan-billing";
import { moveFollowUps } from "@/lib/move-followups";
import { sendSetupNudges } from "@/lib/account-emails";
import { sendYearlyRenewalNotices } from "@/lib/yearly-renewals";
import { runFoundingJobs } from "@/lib/founding";
import { chaseFinishSetup } from "@/lib/finish-setup";
import { sendMissedVerifiedEmails } from "@/lib/verified-email";
import { openDueTownLeads } from "@/lib/town-leads";
import { runFollowUpLadder } from "@/lib/follow-ups";
import { sendTrustpilotInvites } from "@/lib/trustpilot";
import { retryCardReads } from "@/lib/admin/verifications";
import { deleteExpiredIdempotencyKeys } from "@/lib/idempotency";

export const maxDuration = 300;

// Queue due service reminders (Part 11's 30/14/3 engine), apply due price
// reviews, then flush the SMS
// queue (quiet-hours holds, offer nudges). Vercel Cron calls GET daily — see
// vercel.json; on the Hobby plan once a day is the most it allows.
async function run() {
  const remindersQueued = await queueServiceReminders();
  // Ruling 3 — price reviews whose 30-day notice has run out take effect.
  const priceReviewsApplied = await applyDuePriceReviews();
  // Retention spec — pauses that have run their course, and failed payments
  // still unpaid after the 14-day grace period.
  const pausesEnded = await resumeDuePausedPlans();
  const unpaidPlansEnded = await endUnpaidPlans();
  // Retention §4 — a week after a consented move: new-owner lead + letter.
  const moves = await moveFollowUps();
  // Build Review 3 §8 — day 1 "payments not set up", day 3 "no plan yet".
  const setupNudges = await sendSetupNudges();
  // Review 4 — yearly payers hear 30 days before they renew.
  const renewalNotices = await sendYearlyRenewalNotices();
  // 30 Oct update §10 — top 3 spots per town: release, hand on, remind.
  const founding = await runFoundingJobs();
  // Matt, 30 Oct §9.1 — push chasers until payment setup is finished.
  const finishSetupChasers = await chaseFinishSetup();
  // Matt, 30 Oct §11 — a verified engineer who missed "You're verified".
  const verifiedEmails = await sendMissedVerifiedEmails();
  // 30 Oct §10 — town requests past their Founding-first window: alert the rest of the town.
  const townLeadsOpened = await openDueTownLeads();
  // Matt, 6 Nov — a weekly push to owners behind their first month goal.
  const goalNudges = await nudgeBehindGoals();
  const followUps = await runFollowUpLadder();
  const trustpilotInvites = await sendTrustpilotInvites();
  const cardReadsRetried = await retryCardReads();
  // A day after a sign-up or plan change, its Idempotency-Key can't be replayed.
  const idempotencyKeysDeleted = await deleteExpiredIdempotencyKeys();
  const sent = await flushSmsQueue();
  return NextResponse.json({ sent, remindersQueued, priceReviewsApplied, pausesEnded, unpaidPlansEnded, moves, setupNudges, renewalNotices, founding, finishSetupChasers, verifiedEmails, townLeadsOpened, goalNudges, followUps, trustpilotInvites, cardReadsRetried, idempotencyKeysDeleted });
}

// Vercel Cron sends `Authorization: Bearer $CRON_SECRET`.
function isCron(req: Request): boolean {
  const secret = process.env.CRON_SECRET;
  const got = req.headers.get("authorization") ?? "";
  const want = `Bearer ${secret}`;
  return Boolean(secret) && got.length === want.length && timingSafeEqual(Buffer.from(got), Buffer.from(want));
}

export async function GET(req: Request) {
  if (!isCron(req)) return NextResponse.json({ error: "Not found." }, { status: 404 });
  return run();
}

// The dev-only "Run queue now" button in Account. Signed-in engineers only —
// it was previously callable by anyone.
export async function POST() {
  if (!(await getEngineerId())) return NextResponse.json({ error: "Not signed in." }, { status: 401 });
  return run();
}
