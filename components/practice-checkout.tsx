"use client";

import { useEffect, useRef, useState } from "react";
import Image from "next/image";
import { Card, btnClass } from "@/components/ui";
import { coolingOffEnd } from "@/lib/billing-interval";

// Build Review 30 Nov, fix 1 — practice Join used to swap the whole form for
// a two-line note. The page got much shorter, the browser kept its scroll
// position, and the engineer was left looking at the FAQs, with the Direct
// Debit step never shown. This walks the same two steps a real customer sees
// (set up your plan, then the Direct Debit details) and scrolls to the top
// of each one. Nothing is sent anywhere: no customer, plan or mandate, and
// the bank boxes are Stripe's published test values, shown but not editable,
// so nobody types real bank details into a practice run.
const PRACTICE_SORT_CODE = "10-88-00";
const PRACTICE_ACCOUNT = "00012345";

type Step = "plan" | "bank" | "done";

function Badge() {
  return <span className="text-warn tracking-wide">PRACTICE</span>;
}

export function PracticeCheckout({
  planName,
  priceLabel,
  amountLabel,
  engineerName,
  customerName,
  onExit,
}: {
  planName: string;
  /** As the Join button says it, e.g. "£15 a month" / "£165 a year". */
  priceLabel: string;
  /** One collection, e.g. "£15". */
  amountLabel: string;
  engineerName: string;
  customerName: string;
  onExit: () => void;
}) {
  const [step, setStep] = useState<Step>("plan");
  const [agreed, setAgreed] = useState(false);
  const top = useRef<HTMLDivElement>(null);

  // Every step change starts at its own heading, never mid-page.
  useEffect(() => {
    top.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [step]);

  const firstPayment = coolingOffEnd(new Date()).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "long",
    timeZone: "Europe/London",
  });
  const who = customerName.trim() || "your customer";
  const sub = `${planName} · ${priceLabel} · with ${engineerName}`;
  const paymentLine = `First payment ${amountLabel} around ${firstPayment}, after the 14-day cooling-off.`;

  return (
    <div ref={top} className="flex flex-col gap-3 scroll-mt-4">
      <div className="rounded-xl border border-warn bg-warn-tint px-3.5 py-2.5 text-[13px] text-ink">
        <b>
          <Badge />
        </b>{" "}
        · {step === "done" ? "Finished." : `Step ${step === "plan" ? 1 : 2} of 2.`} Nothing here creates a customer or
        takes a payment.
      </div>

      {step === "plan" && (
        <>
          <div>
            <h2 className="font-sans font-semibold text-lg">Set up your plan</h2>
            <p className="text-sm text-muted">{sub}</p>
          </div>
          <Card className="bg-flame-tint border-flame-tint text-[13px]">
            <b>Protected by the Direct Debit Guarantee.</b> Your Direct Debit takes 2–3 days to set up. {paymentLine}
          </Card>
          <Card className="text-[13px]">
            <div className="flex justify-between mb-1">
              <span className="text-muted">Plan</span>
              <b>
                {planName} — {engineerName}
              </b>
            </div>
            <div className="flex justify-between">
              <span className="text-muted">You pay</span>
              <b className="font-mono">{priceLabel}</b>
            </div>
          </Card>
          <p className="text-[13px] text-muted">
            {`In a real sign-up ${who} also checks their address here (it's filled in from your offer when you have it).`}
          </p>
          <label className="flex gap-2 text-[13px] text-muted items-start">
            <input
              type="checkbox"
              checked={agreed}
              onChange={(e) => setAgreed(e.target.checked)}
              className="mt-0.5 h-4 w-4 accent-[#5FA3F0]"
            />
            I agree to the plan terms and the Direct Debit mandate.
          </label>
          <button type="button" disabled={!agreed} onClick={() => setStep("bank")} className={btnClass()}>
            PRACTICE · Join {planName}
          </button>
        </>
      )}

      {step === "bank" && (
        <>
          <div>
            <h2 className="font-sans font-semibold text-lg">Your Direct Debit details</h2>
            <p className="text-sm text-muted">
              {sub}. {paymentLine}
            </p>
          </div>
          <div className="rounded-2xl border border-line bg-paper p-4 flex flex-col gap-3">
            <p className="text-[13px] text-muted">
              {`In a real sign-up, Stripe's secure form opens here and ${who} types their own bank details. These are Stripe's example numbers, so nothing real is entered.`}
            </p>
            <label className="text-[13px] text-muted">
              Sort code
              <input
                readOnly
                value={PRACTICE_SORT_CODE}
                className="mt-1 w-full rounded-[10px] border-[1.5px] border-line bg-panel px-3 py-2.5 text-sm text-ink font-mono"
              />
            </label>
            <label className="text-[13px] text-muted">
              Account number
              <input
                readOnly
                value={PRACTICE_ACCOUNT}
                className="mt-1 w-full rounded-[10px] border-[1.5px] border-line bg-panel px-3 py-2.5 text-sm text-ink font-mono"
              />
            </label>
            <p className="text-[13px] text-muted">
              They confirm the account is in their name and they&apos;re the only person needed to authorise Direct
              Debits from it.
            </p>
          </div>
          <button type="button" onClick={() => setStep("done")} className={btnClass()}>
            PRACTICE · Set up Direct Debit
          </button>
          <button type="button" onClick={() => setStep("plan")} className="text-sm text-muted underline">
            Back
          </button>
          <Image
            src="/brand/stripe/Powered_by_Stripe_white.svg"
            alt="Powered by Stripe"
            width={120}
            height={27}
            unoptimized
            className="mx-auto opacity-80"
          />
        </>
      )}

      {step === "done" && (
        <Card className="text-sm">
          <p className="font-semibold">That&apos;s the whole sign-up.</p>
          <p className="mt-1.5 text-muted">
            {`For real, ${who} would now see "You're all set", get their plan document by email, and nothing is taken until ${firstPayment}. The plan shows on your Home screen straight away. Nothing was saved and no payment was set up.`}
          </p>
          <button type="button" onClick={onExit} className={`${btnClass()} mt-3`}>
            Back to the plans
          </button>
        </Card>
      )}
    </div>
  );
}
