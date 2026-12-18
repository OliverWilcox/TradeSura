import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/db", () => ({ prisma: {} }));

import { coolingOffEnd } from "@/lib/billing-interval";
import { emailText } from "@/lib/email";
import { labelProblem } from "@/lib/visit-reasons";
import { codeStem } from "@/lib/referral-code";
import { planTownSpots } from "@/lib/founding";
import { paymentTotals, unpaidCustomersOf, type Payment } from "@/lib/admin/metrics";
import { renewalOf } from "@/lib/admin/customers";

const uk = (d: Date) => d.toLocaleString("en-GB", { timeZone: "Europe/London" });

describe("cooling-off ends at the end of the 14th UK day after sign-up (B-04)", () => {
  it("gives the legal last day around the clock changes, month ends and leap years", () => {
    const cases: [string, string][] = [
      ["2026-10-19T23:30:00Z", "03/11/2026, 23:59:59"],
      ["2026-10-23T23:59:00Z", "07/11/2026, 23:59:59"],
      ["2026-03-19T23:30:00Z", "02/04/2026, 23:59:59"],
      ["2026-12-17T23:59:00Z", "31/12/2026, 23:59:59"],
      ["2026-02-15T10:00:00Z", "01/03/2026, 23:59:59"],
      ["2028-02-15T10:00:00Z", "29/02/2028, 23:59:59"],
      ["2026-03-29T00:30:00Z", "12/04/2026, 23:59:59"],
      ["2026-10-25T00:30:00Z", "08/11/2026, 23:59:59"],
    ];
    for (const [signup, end] of cases) expect(uk(coolingOffEnd(new Date(signup))), signup).toBe(end);
  });

  it("counts a cancellation late on the last day as inside cooling-off", () => {
    const end = coolingOffEnd(new Date("2026-12-03T10:00:00Z"));
    expect(new Date("2026-12-17T20:51:00Z") < end).toBe(true);
    expect(new Date("2026-12-18T00:00:00Z") < end).toBe(false);
  });
});

describe("the email's text copy (B-18)", () => {
  it("leaves no space before a comma after bold text", () => {
    expect(emailText("<p>It ends on <b>27 December 2026</b>, the end of the month.</p>")).toBe("It ends on 27 December 2026, the end of the month.");
    expect(emailText("<p>We'll refund <strong>£77</strong> for 7 months.</p>")).toBe("We'll refund £77 for 7 months.");
  });
});

describe("a refused label names what was typed (B-22)", () => {
  it("quotes the word itself", () => {
    expect(labelProblem("Emergency call-out")).toBe("Emergency");
    expect(labelProblem("Breakdown / repair")).toBe("Breakdown");
    expect(labelProblem("Boiler broken down")).toBe("broken down");
    expect(labelProblem("BoilerCover")).toBe("BoilerCover");
    expect(labelProblem("Repair")).toBeNull();
  });
});

describe("letter and referral code stems (B-24)", () => {
  it("keeps accented letters as their plain form", () => {
    expect(codeStem({ lastName: "Ångström", tradingName: null, legalName: null })).toBe("ANGSTROM");
    expect(codeStem({ lastName: "Øster", tradingName: null, legalName: null })).toBe("OSTER");
    expect(codeStem({ lastName: "Straße", tradingName: null, legalName: null })).toBe("STRASSE");
    expect(codeStem({ lastName: "Łukasz", tradingName: null, legalName: null })).toBe("LUKASZ");
    expect(codeStem({ lastName: "Smith", tradingName: null, legalName: null })).toBe("SMITH");
  });
});

describe("top spots (B-03)", () => {
  const now = new Date("2026-12-17T12:00:00Z");
  const holder = (spotId: string, engineerId: string, day: number) => ({ spotId, engineerId, heldFrom: new Date(Date.UTC(2026, 11, day)), hasCustomer: true, stillHere: true });
  it("releases a second spot held by the same engineer, keeping the first", () => {
    const plan = planTownSpots([holder("s1", "a", 1), holder("s2", "a", 2), holder("s3", "b", 3)], [], now);
    expect(plan.release).toEqual([{ spotId: "s2", engineerId: "a", reason: "duplicate" }]);
  });
  it("never hands out more than 3", () => {
    const plan = planTownSpots([holder("s1", "a", 1), holder("s2", "b", 2), holder("s3", "c", 3), holder("s4", "d", 4)], [{ engineerId: "e", completedAt: now }], now);
    expect(plan.award).toEqual([]);
  });
});

describe("customers on plan (B-13)", () => {
  it("counts in cooling-off only before the 14 days end", () => {
    const rows = [
      { planId: "p1", engineerId: "e", customerId: "paid", paid: true, inCoolingOff: false },
      { planId: "p2", engineerId: "e", customerId: "new", paid: false, inCoolingOff: true },
      { planId: "p3", engineerId: "e", customerId: "late", paid: false, inCoolingOff: false },
      { planId: "p4", engineerId: "e", customerId: "paid", paid: false, inCoolingOff: true },
    ];
    expect(unpaidCustomersOf(rows)).toEqual({ coolingOff: 1, awaitingPayment: 1 });
  });
});

describe("money after refunds and claims (B-05)", () => {
  const pay = (amountPence: number): Payment => ({ invoiceId: `in_${amountPence}`, amountPence, feePence: Math.floor(amountPence * 0.2), paidAt: new Date(), planId: "p", engineerId: "e", customerId: "c" });
  it("takes refunds and claims off, and a refunded fee off TradeSura's fee", () => {
    const t = paymentTotals([pay(3100), pay(13200)], [{ at: new Date(), planId: "p", amountPence: 3100, feeRefundedPence: 620 }, { at: new Date(), planId: "p", amountPence: 7700, feeRefundedPence: 0 }], [{ at: new Date(), planId: "p", amountPence: 1000 }]);
    expect(t).toEqual({ count: 2, grossPence: 16300, refundedPence: 10800, claimedPence: 1000, netPence: 4500, feePence: 3260 - 620 });
  });
});

describe("the renewal on a customer's record (B-11, B-12)", () => {
  const now = new Date("2026-12-17T12:00:00Z");
  const base = { status: "ACTIVE", billingInterval: "month", renewsAt: null, coolingOffEndsAt: new Date("2026-12-31T23:59:59.999Z"), activatedAt: new Date("2026-12-17T10:00:00Z"), cancelEffectiveAt: null, cancelledAt: null, pausedUntil: null };
  it("says paused, with no payment date, while a plan is paused", () => {
    const r = renewalOf({ ...base, status: "PAUSED", pausedUntil: new Date("2027-01-16T00:00:00Z") }, [], now);
    expect(r).toMatchObject({ at: null, paused: true, pausedUntil: "2027-01-16T00:00:00.000Z", noticeDueAt: null });
  });
  it("gives a new yearly plan its first payment, a renewal a year after it, and the notice 30 days before that", () => {
    const r = renewalOf({ ...base, billingInterval: "year" }, [], now);
    expect(uk(new Date(r.firstPaymentAt!))).toMatch(/^31\/12\/2026/);
    expect(uk(new Date(r.at!))).toMatch(/^31\/12\/2027/);
    expect(uk(new Date(r.noticeDueAt!))).toMatch(/^01\/12\/2027/);
    expect(r.source).toBe("after_first_payment");
  });
  it("uses Stripe's first collection date when it has one", () => {
    const r = renewalOf({ ...base, billingInterval: "year", renewsAt: new Date("2027-01-02T10:00:00Z") }, [], now);
    expect(r).toMatchObject({ firstPaymentAt: "2027-01-02T10:00:00.000Z", firstPaymentSource: "stripe" });
  });
  it("renews a paid yearly plan on Stripe's date", () => {
    const r = renewalOf({ ...base, billingInterval: "year", renewsAt: new Date("2027-12-31T10:00:00Z") }, [], now, new Date("2026-12-31T10:00:00Z"));
    expect(r).toMatchObject({ at: "2027-12-31T10:00:00.000Z", source: "stripe", firstPaymentAt: null });
  });
  it("gives a monthly plan in cooling-off its first collection as the next payment", () => {
    const r = renewalOf(base, [], now);
    expect(r).toMatchObject({ at: "2026-12-31T23:59:59.999Z", source: "worked_out", firstPaymentAt: null });
  });
});
