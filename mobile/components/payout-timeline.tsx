import { useEffect, useState } from "react";
import { View, Text } from "react-native";
import { api } from "@/lib/api";
import { Micro } from "@/components/ui";

type Timeline = {
  joinedAt: string;
  coolingOffEndsAt: string;
  firstCollectionAt: string;
  clearsAt: string;
  payoutAt: string;
  /** Bank holidays moved the Friday payout (Build Review 30 Nov). */
  payoutNote?: string;
};
type View_ = {
  basis: "customer" | "example";
  customerFirstName: string | null;
  timeline: Timeline;
  // Older servers don't send it; then the footnote stays general.
  firstPayoutHeld?: boolean;
};

// "Fri 27 Nov" — the dates are whole UK days (lib/payout-timeline.ts).
function day(iso: string) {
  return new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-GB", {
    weekday: "short",
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  });
}

// Matt, 30 Oct §9.3 — joins › 14-day cooling-off › first collection › about
// 3 working days for Bacs › Friday payout, with real dates. On the payment
// screen and the Payouts tab. Renders nothing until the dates arrive.
export function PayoutTimeline({ refreshKey }: { refreshKey?: unknown }) {
  const [data, setData] = useState<View_ | null>(null);

  useEffect(() => {
    api<View_>("/api/payouts/timeline")
      .then(setData)
      .catch(() => {});
  }, [refreshKey]);

  if (!data) return null;
  const t = data.timeline;
  const who = data.customerFirstName;
  const steps: [string, string][] = [
    [who ? `${who} joined` : "A customer joins today", day(t.joinedAt)],
    ["14-day cooling-off ends", day(t.coolingOffEndsAt)],
    ["First payment taken by Direct Debit", day(t.firstCollectionAt)],
    ["Payment clears (about 3 working days)", day(t.clearsAt)],
    [data.firstPayoutHeld ? "Your first payout" : who ? "Your first payout" : "Paid to your bank", day(t.payoutAt)],
  ];

  return (
    <View className="rounded-2xl border border-line-strong p-4">
      <Micro className="mb-2">{who ? "When you get paid" : "How the money reaches you"}</Micro>
      {steps.map(([label, date], i) => (
        // Top-aligned so a label that wraps keeps its dot and date on its first line (QA 26 Nov).
        <View key={label} className="flex-row items-start gap-3 py-1.5">
          <View className="items-center pt-[5px]" style={{ width: 22 }}>
            <View
              className={i === steps.length - 1 ? "h-3 w-3 rounded-full bg-flame" : "h-2.5 w-2.5 rounded-full border-2 border-flame"}
            />
          </View>
          <Text className="flex-1 text-[14.5px] leading-[20px] text-ink">{label}</Text>
          <Text className={`shrink-0 text-right text-[14.5px] leading-[20px] ${i === steps.length - 1 ? "font-bold text-ink" : "text-muted"}`}>
            {date}
          </Text>
        </View>
      ))}
      {/* Build Review 30 Nov — "Tue 29 Dec" needs its reason: Christmas moved it off the Friday. */}
      {t.payoutNote && (
        <Text className="mt-2 text-[13px] leading-[18px] font-semibold text-ink">{t.payoutNote}</Text>
      )}
      {/* Matt, 16 Nov: the date read as if the 7-day hold came on top. It's in it. */}
      <Text className="mt-2 text-[13px] leading-[18px] text-muted">
        {data.firstPayoutHeld === true
          ? "This is your real first payout date. It already allows for the 7 days a new account's first payment is held. After that, you're paid every Friday for whatever has cleared."
          : data.firstPayoutHeld === false
            ? "Paid every Friday: each payment reaches you the Friday after it clears."
            : "Paid every Friday. A new account's first payout is held for about 7 days, so the first one takes a little longer; after that, each payment reaches you the Friday after it clears."}
      </Text>
    </View>
  );
}
