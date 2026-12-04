import { useEffect, useRef, useState, type ReactNode } from "react";
import { View, Text, ScrollView, Pressable } from "react-native";
import { router } from "expo-router";
import { SafeAreaView } from "react-native-safe-area-context";
import * as WebBrowser from "expo-web-browser";
import { api, ApiError } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import { getConnectLinkWithRetry, stripeResultError } from "@/lib/stripe";
import { AppHeader, Button, OpeningStripe } from "@/components/ui";
import { Icon, type IconName } from "@/components/icon";
import { StripeBadge } from "@/components/stripe-badge";
import { PayoutTimeline } from "@/components/payout-timeline";
import { useSetupExit } from "@/lib/setup-exit";
import { StripeOnboarding, embeddedOnboardingAvailable } from "@/components/stripe-onboarding";

// 2026 Build Guide TARGET_pre_stripe — "Get paid every Friday". Sets
// expectations before handing over to Stripe's hosted onboarding: how the
// money flows, why Stripe asks questions, and what to have ready.

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <View className="rounded-2xl border border-line-strong p-4">
      <Text className="mb-2.5 text-[13px] font-bold uppercase tracking-[0.1em] text-flame">{title}</Text>
      {children}
    </View>
  );
}

function FlowRow({ icon, n, children }: { icon: IconName; n: number; children: ReactNode }) {
  return (
    <View className="flex-row items-center gap-3.5 py-2">
      <Icon name={icon} size={22} />
      <Text className="w-4 text-[18px] font-bold text-ink">{n}</Text>
      <Text className="flex-1 text-[15.5px] text-ink">{children}</Text>
    </View>
  );
}

export default function GetPaid() {
  const { me, refreshMe } = useAuth();
  const { exit } = useSetupExit();
  // Creating the Stripe account takes several slow calls: start it while the
  // engineer reads this screen, so "Continue to Stripe" only fetches the link.
  const prepared = useRef<Promise<unknown> | null>(null);
  useEffect(() => {
    if (me?.role === "staff" || me?.stripeConnected) return;
    prepared.current = api("/api/stripe/prepare", { method: "POST" }).catch(() => {});
  }, [me?.role, me?.stripeConnected]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Set after coming back from Stripe without payments switched on.
  const [returned, setReturned] = useState(false);
  // Matt, 12 Nov — Stripe's form inside this screen (web build, Custom accounts).
  const [embedded, setEmbedded] = useState<{ clientSecret: string; publishableKey: string } | null>(null);

  // Same as coming back from the hosted form: read the account's status, never reset.
  async function afterForm(finished: boolean, recheck = false) {
    let fresh = await refreshMe();
    // Stripe switches payments on a few seconds after the in-app form's
    // final submit, so look once more before showing "In review".
    if (recheck && fresh?.stripeState !== "ready") {
      await new Promise((r) => setTimeout(r, 5000));
      fresh = await refreshMe();
    }
    if (fresh?.stripeState === "ready") router.replace("/payments-ready");
    else if (finished || fresh?.stripeState === "needs_more") setReturned(true);
  }

  async function connectStripe() {
    setBusy(true);
    setError(null);
    try {
      if (embeddedOnboardingAvailable) {
        await prepared.current;
        const s = await api<{ mode: "embedded" | "hosted"; clientSecret?: string; publishableKey?: string }>(
          "/api/stripe/onboarding-session",
          { method: "POST" },
        );
        if (s.mode === "embedded" && s.clientSecret && s.publishableKey) {
          setEmbedded({ clientSecret: s.clientSecret, publishableKey: s.publishableKey });
          return;
        }
      }
      // Build Guide v2 review 17 Sept, B3 — see lib/stripe.ts's
      // getConnectLinkWithRetry for why a single retry belongs here.
      // Never race the background set-up into a second account.
      await prepared.current;
      const { url } = await getConnectLinkWithRetry();
      // Build Guide v2 Part 17.1 — an ephemeral session kills iOS's "wants
      // to use stripe.com" prompt (ignored, harmlessly, on Android).
      const result = await WebBrowser.openAuthSessionAsync(url, "tradesura://onboarding", {
        preferEphemeralSession: true,
      });
      const err = stripeResultError(result);
      if (err) setError(err);
      // Build Review 3 — read the account's status on every way back
      // (finished, "Return to TradeSura", or closing the sheet), never reset.
      else await afterForm(result.type === "success");
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Couldn't start payment setup.");
    } finally {
      setBusy(false);
    }
  }

  const state = me?.stripeState;
  // Review 4 — while Stripe reviews there's nothing for the engineer to do:
  // no checklist, no "Finish with Stripe", just the way back to setup.
  const reviewing =
    state === "checking" || Boolean(me?.stripeConnected && !me?.stripePayoutsEnabled && state !== "needs_more");
  const cta = embeddedOnboardingAvailable
    ? state === "needs_more"
      ? "Add the missing detail"
      : me?.stripeDetailsSubmitted || state === "half"
        ? "Finish setting up payments"
        : "Set up payments"
    : state === "needs_more"
      ? "Add the missing detail"
      : me?.stripeDetailsSubmitted || state === "half"
        ? "Finish setting up payments"
        : "Set up payments";

  return (
    <View className="flex-1 bg-bg">
      <SafeAreaView edges={["top"]} className="bg-iron">
        <AppHeader title="Getting started · Get paid" />
      </SafeAreaView>
      <ScrollView contentContainerClassName="gap-3 px-4 pb-8 pt-5 w-full max-w-content self-center md:pt-8">
        <View className="flex-row items-center justify-center gap-6 py-3">
          {/* A Direct Debit set up on the customer's phone — a tick, not contactless. */}
          <View
            className="h-24 w-16 items-center justify-center gap-1 rounded-2xl border-2 border-white/80"
            accessibilityLabel="Direct Debit set up on the customer's phone"
          >
            <Icon name="verified" size={28} color="#3dd68c" />
            <Text className="text-[13px] font-bold tracking-[0.06em] text-ink">DD</Text>
          </View>
          <Icon name="chevron" size={26} color="#c9d6e6" />
          <View className="items-center justify-center">
            <Icon name="bank" size={64} color="#c9d6e6" />
            <View className="absolute -bottom-1 -right-3 h-9 w-9 items-center justify-center rounded-full bg-ok">
              <Icon name="pound" size={18} color="#0f2140" weight="bold" />
            </View>
          </View>
        </View>
        <Text className="text-[28px] font-extrabold text-ink">Get paid every Friday</Text>

        <Section title="How your money flows">
          <FlowRow icon="calendar" n={1}>
            Your customer pays monthly by Direct Debit
          </FlowRow>
          <FlowRow icon="pound" n={2}>
            You keep <Text className="font-bold text-ok">80%</Text>
          </FlowRow>
          <FlowRow icon="bank" n={3}>
            Paid into your bank every Friday
          </FlowRow>
        </Section>

        {/* Matt, 30 Oct §9.3 — the same flow, with real dates. */}
        <PayoutTimeline />

        <Section title="Why we ask a few questions">
          <Text className="text-[15.5px] leading-[23px] text-ink">
            The law requires every business that takes payments to be checked. It&apos;s a one-off.
            We&apos;ve already filled in what we can from your sign-up, so you just check it.
          </Text>
        </Section>

        {!reviewing && (
        <Section title="Have these ready · about 3 minutes">
          {[
            "Your bank sort code and account number",
            "Your date of birth and home address",
            "Sometimes a photo of your driving licence or passport",
          ].map((t) => (
            <View key={t} className="flex-row items-center gap-3 py-1.5">
              <View className="h-7 w-7 items-center justify-center rounded-full border-[1.5px] border-flame">
                <Icon name="check" size={13} color="#5fa3f0" weight="bold" />
              </View>
              <Text className="flex-1 text-[15px] text-ink">{t}</Text>
            </View>
          ))}
        </Section>
        )}

        <View className="flex-row gap-2.5 px-1">
          <Icon name="lock" size={16} color="#9fb6d0" />
          <Text className="flex-1 text-[13.5px] leading-[20px] text-muted">
            Your details go straight to our FCA-regulated payments partner. Stop halfway and
            we&apos;ll save your progress.
          </Text>
        </View>

        <View className="items-center py-1">
          <StripeBadge />
        </View>

        {returned && (state === "needs_more" || state === "half") && (
          <View className="rounded-2xl border border-warn/50 bg-warn-tint p-4">
            <Text className="text-[15.5px] font-bold text-warn">
              {state === "half" ? "Payments half set up" : "One more thing needed"}
            </Text>
            <Text className="mt-1 text-[14px] leading-[20px] text-ink">
              {state === "half"
                ? "About 1 minute left. Your progress is saved, so you carry on where you stopped."
                : "We need one more detail before you can be paid. It only takes a moment."}
            </Text>
          </View>
        )}
        {reviewing && (
          <View className="rounded-2xl border border-warn/50 bg-warn-tint p-4">
            <Text className="text-[15.5px] font-bold text-warn">In review · usually confirmed within 24 hours</Text>
            <Text className="mt-1 text-[14px] leading-[20px] text-ink">
              Nothing more to do. We&apos;ll let you know when payments are on.
            </Text>
          </View>
        )}

        {error && (
          <Text className="px-1 text-sm text-danger">
            {error} Tap &ldquo;{cta}&rdquo; to try again.
          </Text>
        )}

        {embedded ? (
          <View className="overflow-hidden rounded-2xl border border-line-strong bg-bg p-3">
            {/* Same navy as the form's own colorBackground, so only this one rounded border shows. */}
            <StripeOnboarding
              clientSecret={embedded.clientSecret}
              publishableKey={embedded.publishableKey}
              onExit={() => {
                setEmbedded(null);
                afterForm(true, true).catch(() => {});
              }}
            />
          </View>
        ) : reviewing ? (
          <Button onPress={() => exit(() => router.navigate("/onboarding"))}>Back to setup</Button>
        ) : (
          <>
            <Button onPress={connectStripe} disabled={busy}>
              {cta}
            </Button>
            {busy && <OpeningStripe />}
            <Pressable onPress={() => exit()} className="items-center py-2.5">
              <Text className="text-[15px] font-semibold text-flame">I&apos;ll do this later</Text>
            </Pressable>
          </>
        )}
      </ScrollView>
    </View>
  );
}
