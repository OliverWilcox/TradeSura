import { coolingOffEnd } from "@/lib/billing-interval";

// Matt, 30 Oct §9.3 — "joins › 14-day cooling-off › first collection › about
// 3 working days for Bacs › Friday payout", with real dates. Payouts run
// weekly on Fridays (lib/stripe.ts setFridayPayouts). Stripe also holds a new
// account's money for about 7 days before its first payout (test-mode GB
// accounts show settlement delay_days 7), so a collection is paid out on the
// first Friday after BOTH the Bacs payment has cleared and the hold has run.
export const BACS_CLEAR_WORKING_DAYS = 3;
export const FIRST_PAYOUT_HOLD_DAYS = 7;

const DAY = 24 * 60 * 60 * 1000;

// England and Wales bank holidays (gov.uk), so "3 working days" over
// Christmas is honest. Bacs doesn't run on them.
const BANK_HOLIDAYS = new Set([
  "2026-01-01", "2026-04-03", "2026-04-06", "2026-05-04", "2026-05-25", "2026-08-31", "2026-12-25", "2026-12-28",
  "2027-01-01", "2027-03-26", "2027-03-29", "2027-05-03", "2027-05-31", "2027-08-30", "2027-12-27", "2027-12-28",
]);

// Dates are whole UK days; working at midday UTC keeps them clear of the
// clock change.
function day(d: Date): Date {
  const x = new Date(d.toLocaleDateString("en-CA", { timeZone: "Europe/London" }) + "T12:00:00Z");
  return x;
}
const iso = (d: Date) => d.toISOString().slice(0, 10);
const isWorkingDay = (d: Date) => d.getUTCDay() !== 0 && d.getUTCDay() !== 6 && !BANK_HOLIDAYS.has(iso(d));

export function addWorkingDays(from: Date, n: number): Date {
  let d = day(from);
  let left = n;
  while (left > 0) {
    d = new Date(d.getTime() + DAY);
    if (isWorkingDay(d)) left -= 1;
  }
  return d;
}

/** The first Friday on or after this day. */
export function fridayOnOrAfter(from: Date): Date {
  const d = day(from);
  return new Date(d.getTime() + ((5 - d.getUTCDay() + 7) % 7) * DAY);
}

export type PayoutTimeline = {
  joinedAt: string;
  coolingOffEndsAt: string;
  firstCollectionAt: string;
  clearsAt: string;
  payoutAt: string;
  /** Build Review 30 Nov — set when bank holidays move the Friday payout, e.g. "Fri 25 Dec is Christmas Day…". */
  payoutNote?: string;
};

// Names for the holidays a Friday payout can land on or run into.
const HOLIDAY_NAMES: Record<string, string> = {
  "12-25": "Christmas Day",
  "12-26": "Boxing Day",
  "01-01": "New Year's Day",
};

/**
 * Why a payout isn't on its Friday: "Fri 25 Dec is Christmas Day and Mon 28 Dec
 * is a bank holiday, so this payout reaches your bank on Tue 29 Dec."
 */
export function holidayShiftNote(friday: Date, payout: Date): string | undefined {
  if (iso(friday) === iso(payout)) return undefined;
  const parts: string[] = [];
  for (let d = friday; d < payout; d = new Date(d.getTime() + DAY)) {
    if (!BANK_HOLIDAYS.has(iso(d))) continue;
    const name = HOLIDAY_NAMES[iso(d).slice(5)];
    parts.push(`${shortDay(iso(d))} is ${name ?? "a bank holiday"}`);
  }
  if (parts.length === 0) return undefined;
  const list = parts.length > 1 ? `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}` : parts[0];
  return `${list}, so this payout reaches your bank on ${shortDay(iso(payout))}, the next working day.`;
}

/**
 * One customer's money, from joining to the engineer's bank. `firstCollectionAt`
 * is the plan's real first collection (Plan.coolingOffEndsAt) when known.
 * `holdDays` is Stripe's hold: FIRST_PAYOUT_HOLD_DAYS until the engineer's
 * first payout, 0 after (the weekly Friday run picks up what's cleared).
 * A payout date already in the past rolls on to the coming Friday.
 */
export function payoutTimeline(opts: {
  joinedAt: Date;
  firstCollectionAt?: Date | null;
  holdDays?: number;
  now?: Date;
}): PayoutTimeline {
  const joined = day(opts.joinedAt);
  const coolingOff = day(coolingOffEnd(opts.joinedAt));
  const collection = day(opts.firstCollectionAt ?? coolingOffEnd(opts.joinedAt));
  const clears = addWorkingDays(collection, BACS_CLEAR_WORKING_DAYS);
  const held = new Date(collection.getTime() + (opts.holdDays ?? FIRST_PAYOUT_HOLD_DAYS) * DAY);
  const today = day(opts.now ?? new Date());
  const ready = held > clears ? held : clears;
  const friday = fridayOnOrAfter(ready < today ? today : ready);
  // A bank-holiday Friday's payout reaches the bank the next working day.
  const payout = isWorkingDay(friday) ? friday : addWorkingDays(friday, 1);
  const payoutNote = holidayShiftNote(friday, payout);
  return {
    joinedAt: iso(joined),
    coolingOffEndsAt: iso(coolingOff),
    firstCollectionAt: iso(collection),
    clearsAt: iso(clears),
    payoutAt: iso(payout),
    ...(payoutNote ? { payoutNote } : {}),
  };
}

/** "Fri 4 Dec" — how Home and the timeline show a date. */
export function shortDay(isoDate: string): string {
  return new Date(`${isoDate}T12:00:00Z`).toLocaleDateString("en-GB", {
    weekday: "short",
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  });
}
