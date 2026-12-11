import { useCallback, useEffect, useRef, useState } from "react";
import {
  View,
  Text,
  Pressable,
  Animated,
  AccessibilityInfo,
  AppState,
  ScrollView,
  TextInput,
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  useWindowDimensions,
} from "react-native";
import { router, useFocusEffect, useLocalSearchParams } from "expo-router";
import * as Haptics from "expo-haptics";
import { SafeAreaView } from "react-native-safe-area-context";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import { Lockup } from "@/components/ui";
import { AuthBackdrop } from "@/components/auth-backdrop";
import { Icon } from "@/components/icon";
import { PoweredByStripe } from "@/components/stripe-badge";
import { EnvelopeIllustration, WelcomeCarousel } from "@/components/welcome-carousel";
import { findClaimCode, pasteClaimCode } from "@/lib/clipboard";
import { installClaimCode } from "@/lib/install-claim";

type ClaimResolved =
  | { valid: true; personalised: boolean; firstName?: string; businessName?: string }
  | { valid: false };

function fire(event: string, meta?: Record<string, unknown>) {
  api("/api/telemetry/welcome", { method: "POST", body: JSON.stringify({ event, meta }) }).catch(
    () => {
      // best-effort — telemetry never blocks the screen
    },
  );
}

function prettifySlug(slug: string): string {
  return slug
    .split("-")
    .map((w) => (w ? w[0].toUpperCase() + w.slice(1) : w))
    .join(" ");
}

// W0 — the first screen a signed-out engineer sees. One message, one primary
// action: get him to Start now within five seconds. Shown once per launch,
// never to a signed-in engineer (see (tabs)/_layout.tsx's redirect, and the
// safety-net check below for anyone who deep-links here while already
// signed in). Language law: never insurance/cover/protection/warranty/
// doorstep — "care plans", "at the end of the job", "you keep 80%".
export default function Welcome() {
  const { token } = useAuth();
  const { width: winWidth, height: winHeight } = useWindowDimensions();
  const compact = winHeight < 700 || winWidth < 380;
  const spacious = !compact && winHeight >= 860;
  // On truly tiny/short viewports (< 650px), embed the letter-code entry as
  // Slide 1 of the carousel so the screen still fits without scrolling.
  const embedCodeInSlider = winHeight < 650;
  const [codeFocused, setCodeFocused] = useState(false);
  const {
    code,
    ref: refParam,
    name: referrerNameParam,
    src,
    t: claimToken,
  } = useLocalSearchParams<{ code?: string; ref?: string; name?: string; src?: string; t?: string }>();

  const [claim, setClaim] = useState<ClaimResolved | null>(null);
  const [reduceMotion, setReduceMotion] = useState(false);
  // 30 Oct update 3.2 — the iPhone backup when the store doesn't carry the
  // code through: paste it from the text, or type it from the letter.
  const [codeInput, setCodeInput] = useState("");
  // The keyboard covered the code box (QA 26 Nov): scroll it into view on focus.
  const scrollRef = useRef<ScrollView>(null);
  const codeBoxY = useRef(0);
  const [codeBusy, setCodeBusy] = useState(false);
  const [codeError, setCodeError] = useState<string | null>(null);
  const dismissedFired = useRef(false);
  const acted = useRef(false);

  // Safety net: a signed-in engineer who lands here via a stale deep link
  // (an old claim/referral link tapped after already signing up) skips
  // straight through, same as if he'd never seen this screen.
  // Focus-scoped: this screen stays mounted under sign-up in the stack, and
  // an unscoped effect fired the moment signup signed in — replacing the
  // "Building your account" → Getting Started hub hand-off with the bare
  // dashboard (29 Sept review: "the onboarding wizard doesn't fire").
  useFocusEffect(
    useCallback(() => {
      if (token) router.replace("/");
    }, [token]),
  );

  useEffect(() => {
    AccessibilityInfo.isReduceMotionEnabled().then(setReduceMotion);
  }, []);

  // Letter → app (Matt, 13 Nov): on the first open without a code, look for
  // the one the letter's claim page sent through the install.
  useEffect(() => {
    if (code || token || refParam) return;
    let cancelled = false;
    installClaimCode().then((found) => {
      if (found && !cancelled) router.setParams({ code: found });
    });
    return () => {
      cancelled = true;
    };
  }, [code, token, refParam]);

  useEffect(() => {
    if (!code) return;
    let cancelled = false;
    // `t` comes from the personal link we text: only it unlocks the details
    // they confirmed on the claim page (a bare code shows just the letter's).
    api<ClaimResolved>(`/api/claim/resolve?code=${encodeURIComponent(code)}${claimToken ? `&t=${encodeURIComponent(claimToken)}` : ""}`)
      .then((r) => {
        if (!cancelled) setClaim(r);
      })
      .catch(() => {
        // Not a dead end — falls through to the generic screen.
      });
    return () => {
      cancelled = true;
    };
  }, [code, claimToken]);

  const source = claim?.valid && claim.personalised ? "claim" : refParam ? "referral" : "organic";

  useEffect(() => {
    // Fires once we know whether a claim code resolved (or immediately for
    // organic/referral) — not before, so "source" is accurate.
    if (code && claim === null) return;
    fire("welcome_viewed", { source });
  }, [code, claim, source]);

  useEffect(() => {
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "background" && !acted.current && !dismissedFired.current) {
        dismissedFired.current = true;
        fire("welcome_dismissed", { source });
      }
    });
    return () => sub.remove();
  }, [source]);

  // ---- motion --------------------------------------------------------
  // useState initializer (not useRef().current) — same "stable mutable
  // container" idiom, but doesn't trip the react-hooks/refs rule, which
  // treats any .current read outside an effect/handler as unsafe.
  const [brandAnim] = useState(() => new Animated.Value(0));
  const [heroAnim] = useState(() => new Animated.Value(0));
  const [carouselAnim] = useState(() => new Animated.Value(0));
  const [ctaAnim] = useState(() => new Animated.Value(0));

  useEffect(() => {
    if (reduceMotion) {
      [brandAnim, heroAnim, carouselAnim, ctaAnim].forEach((v) => v.setValue(1));
      return;
    }
    const stagger = [brandAnim, heroAnim, carouselAnim, ctaAnim].map((v) =>
      Animated.timing(v, { toValue: 1, duration: 260, useNativeDriver: true }),
    );
    Animated.stagger(80, stagger).start();
  }, [reduceMotion, brandAnim, heroAnim, carouselAnim, ctaAnim]);

  const fadeRise = (v: Animated.Value) => ({
    opacity: v,
    transform: [{ translateY: v.interpolate({ inputRange: [0, 1], outputRange: [10, 0] }) }],
  });

  // ---- content ---------------------------------------------------------
  const personalisedName =
    claim?.valid && claim.personalised ? (claim.businessName ?? claim.firstName ?? null) : null;
  const referrerName = referrerNameParam || (refParam ? prettifySlug(refParam) : null);

  // Sign-up's link source. How it works passes it on too, so a letter code
  // isn't lost on the way through (Matt, 16 Nov: asked how he'd heard).
  const signUpParams = {
    ...(code ? { code } : {}),
    ...(code && claimToken ? { t: claimToken } : {}),
    ...(refParam ? { ref: refParam } : {}),
    // e.g. ?src=email on a campaign link — sign-up records it and skips
    // "How did you hear about us?".
    ...(src ? { src } : {}),
  };

  function startPrimary() {
    acted.current = true;
    if (!reduceMotion) Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    fire("welcome_start_tapped", { source });
    router.push({
      pathname: "/sign-up",
      params: signUpParams,
    });
  }

  // A valid code reloads this screen with ?code=, so it greets them by
  // business exactly as the letter's QR and the text's link do.
  async function submitCode(raw: string) {
    const found = findClaimCode(raw);
    if (!found) {
      setCodeError("That doesn't look like a code — type it as it's printed on your letter.");
      return;
    }
    setCodeBusy(true);
    setCodeError(null);
    try {
      const r = await api<ClaimResolved>(`/api/claim/resolve?code=${encodeURIComponent(found)}`);
      if (!r.valid) {
        setCodeError("We couldn't find that code — check it against your letter, or just tap Start now.");
        return;
      }
      fire("welcome_code_entered", { via: raw === codeInput ? "typed" : "pasted" });
      setCodeInput(found);
      router.setParams({ code: found });
    } catch {
      setCodeError("We couldn't check that code — check your signal and try again.");
    } finally {
      setCodeBusy(false);
    }
  }

  async function pasteCode() {
    const found = await pasteClaimCode();
    if (!found) {
      setCodeError("No code found to paste — type the code from your letter or text instead.");
      return;
    }
    setCodeInput(found);
    submitCode(found);
  }

  function goSignIn() {
    acted.current = true;
    fire("welcome_signin_tapped", { source });
    router.push("/sign-in");
  }

  return (
    <View className="flex-1 overflow-hidden bg-night">
      <AuthBackdrop fadeToNavy />
      <SafeAreaView edges={["top", "bottom"]} className="flex-1">
        <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined} className="flex-1">
        {/* Fit the guide's compact copy at default text size. Keep scrolling
            available for small screens and larger accessibility text. */}
        <ScrollView
          ref={scrollRef}
          keyboardShouldPersistTaps="handled"
          className="flex-1"
          contentContainerStyle={{
            flexGrow: 1,
            paddingHorizontal: compact ? 16 : spacious ? 24 : 20,
            paddingTop: compact ? 10 : spacious ? 26 : 16,
            paddingBottom: compact ? 2 : 4,
            width: "100%",
            maxWidth: 520,
            alignSelf: "center",
          }}
          showsVerticalScrollIndicator={false}
          bounces={false}
        >
          <Animated.View style={fadeRise(brandAnim)}>
            <Text className="tabular-nums text-[13px] font-bold uppercase tracking-[2.5px] text-brand-blue-lift">
              Care plan platform
            </Text>
            <View className={spacious ? "mt-2" : "mt-1"}>
              <Lockup height={compact ? 34 : spacious ? 48 : 40} registered />
            </View>
            {/* 4 Oct notes 3.2 — white, it was getting lost in grey. */}
            <Text className={`${spacious ? "mt-1.5 text-[14.5px]" : "mt-1 text-[13.5px]"} font-medium text-white`}>
              Your trade. On plan.
            </Text>
          </Animated.View>

          {/* Hero text floats naturally in between the top tagline and the bottom-anchored cards + CTA */}
          <View style={{ flexGrow: 1, flexShrink: 0, justifyContent: "center", paddingVertical: compact ? 10 : spacious ? 20 : 14 }}>
            <Animated.View style={fadeRise(heroAnim)}>
            {personalisedName ? (
              <>
                {/* 30 Oct update 3.1 — "Welcome [Business], your account is
                    waiting". Only the business name from the letter. */}
                <Text className={`${compact ? "text-[21px] leading-[26px]" : spacious ? "text-[26px] leading-[32px]" : "text-[24px] leading-[29px]"} font-extrabold tracking-tight text-white`}>
                  Welcome {personalisedName}, your account is waiting.
                </Text>
                <Text className={`${spacious ? "mt-2.5 text-[15px] leading-[21px]" : "mt-1.5 text-[14px] leading-[19px]"} text-white/85`}>
                  Finish setting it up in about 2 minutes.
                </Text>
              </>
            ) : (
              <>
                {/* Sculptural hero headline — larger and softly inset on standard/spacious viewports, compact on small heights */}
                <View style={{ paddingHorizontal: compact ? 2 : 8, maxWidth: compact ? undefined : 335 }}>
                  <Text
                    className={`${compact ? "text-[25px] leading-[30px]" : spacious ? "text-[38px] leading-[43px]" : "text-[34px] leading-[39px]"} font-extrabold tracking-[-0.7px] text-white`}
                  >
                    Your customers,{"\n"}paying you every month.
                  </Text>
                  {referrerName && (
                    <Text className="mt-2 text-[14px] font-medium text-brand-blue-lift">
                      {referrerName} recommended TradeSura.
                    </Text>
                  )}
                </View>
              </>
            )}
            </Animated.View>
          </View>

          {/* Bottom-anchored cards + CTA so cards scale down from the top and stay cleanly above Start now */}
          <View style={{ gap: compact ? 14 : spacious ? 20 : 18 }}>
          {!personalisedName && (
            <View style={{ gap: compact ? 8 : 10 }}>
              {!embedCodeInSlider && (
                <View
                  className={`${spacious ? "p-3.5" : "p-3"} overflow-hidden rounded-2xl bg-white`}
                  onLayout={(e) => {
                    codeBoxY.current = e.nativeEvent.layout.y;
                  }}
                >
                  <View className="flex-row items-center gap-2.5">
                    <EnvelopeIllustration active reduceMotion={reduceMotion} size={40} tone="light" />
                    <View className="min-w-0 flex-1 gap-0.5">
                      <Text className="text-[14px] font-bold leading-[18px] text-[#0B1A2E]">
                        Got a letter or a text?
                      </Text>
                      <Text className="text-[13px] leading-[17px] text-[#5B6B80]">
                        Claim your pre-built page
                      </Text>
                    </View>
                    <Pressable
                      onPress={pasteCode}
                      disabled={codeBusy}
                      hitSlop={6}
                      className="min-h-[34px] flex-row items-center gap-1.5 rounded-lg border border-[#5FA3F0]/50 bg-[#EEF5FD] px-3 py-1"
                      accessibilityRole="button"
                    >
                      <Icon name="copy" size={14} color="#1966CC" weight="semibold" />
                      <Text className="text-[13.5px] font-bold text-[#1966CC]">Paste</Text>
                    </Pressable>
                  </View>
                  <View className="mt-2.5 flex-row gap-2">
                    <TextInput
                      value={codeInput}
                      onChangeText={(v) => {
                        setCodeInput(v);
                        setCodeError(null);
                      }}
                      onSubmitEditing={() => submitCode(codeInput)}
                      onFocus={() =>
                        setTimeout(() => scrollRef.current?.scrollTo({ y: Math.max(0, codeBoxY.current - 16), animated: true }), 250)
                      }
                      // Short enough to show in full beside Go (QA 26 Nov).
                      placeholder="Or type your code"
                      placeholderTextColor="#7A8CA3"
                      autoCapitalize="characters"
                      autoCorrect={false}
                      autoComplete="off"
                      returnKeyType="go"
                      accessibilityLabel="Your code"
                      className="h-11 flex-1 rounded-xl border bg-[#F3F6FA] px-3.5 text-[15px] font-medium text-[#0B1A2E]"
                      style={{ borderColor: codeError ? "#DC2626" : "#D5DFE9" }}
                    />
                    <Pressable
                      onPress={() => submitCode(codeInput)}
                      disabled={codeBusy || !codeInput.trim()}
                      className={`h-11 min-w-[60px] items-center justify-center rounded-xl bg-[#0B1A2E] px-3 ${!codeInput.trim() ? "opacity-45" : ""}`}
                      accessibilityRole="button"
                    >
                      {codeBusy ? <ActivityIndicator color="#FFFFFF" /> : <Text className="text-[14px] font-bold text-white">Go</Text>}
                    </Pressable>
                  </View>
                  {codeError && <Text className="mt-1.5 text-[13px] leading-[18px] text-[#DC2626]">{codeError}</Text>}
                </View>
              )}

              <Animated.View style={fadeRise(carouselAnim)}>
                <WelcomeCarousel
                  reduceMotion={reduceMotion}
                  compact={compact}
                  spacious={spacious}
                  pauseAuto={codeFocused || codeInput.trim().length > 0}
                  codeSlide={
                    embedCodeInSlider ? (
                      <View>
                        <View className="flex-row items-center gap-2.5">
                          <EnvelopeIllustration active reduceMotion={reduceMotion} size={36} />
                          <View className="min-w-0 flex-1">
                            <Text className="text-[13.5px] font-bold text-white">
                              Got a letter or a text?
                            </Text>
                            <Text className="text-[13px] text-white/65">Claim your pre-built page</Text>
                          </View>
                          <Pressable
                            onPress={pasteCode}
                            disabled={codeBusy}
                            hitSlop={6}
                            className="min-h-[34px] flex-row items-center gap-1.5 rounded-lg border border-brand-blue bg-brand-blue/15 px-2.5 py-1"
                            accessibilityRole="button"
                          >
                            <Icon name="copy" size={14} color="#ffffff" weight="semibold" />
                            <Text className="text-[13px] font-bold text-white">Paste</Text>
                          </Pressable>
                        </View>
                        <View className="mt-2 flex-row gap-2">
                          <TextInput
                            value={codeInput}
                            onChangeText={(v) => {
                              setCodeInput(v);
                              setCodeError(null);
                            }}
                            onFocus={() => setCodeFocused(true)}
                            onBlur={() => setCodeFocused(false)}
                            onSubmitEditing={() => submitCode(codeInput)}
                            placeholder="Or type your code"
                            placeholderTextColor="#6e86a3"
                            autoCapitalize="characters"
                            autoCorrect={false}
                            autoComplete="off"
                            returnKeyType="go"
                            accessibilityLabel="Your code"
                            className="h-10 flex-1 rounded-xl border bg-[#081321] px-3 text-[15px] text-white"
                            style={{ borderColor: codeError ? "#FF6B6B" : "rgba(255,255,255,0.28)" }}
                          />
                          <Pressable
                            onPress={() => submitCode(codeInput)}
                            disabled={codeBusy || !codeInput.trim()}
                            className={`h-10 min-w-[56px] items-center justify-center rounded-xl bg-white px-3 ${!codeInput.trim() ? "opacity-50" : ""}`}
                            accessibilityRole="button"
                          >
                            {codeBusy ? (
                              <ActivityIndicator color="#0F2140" />
                            ) : (
                              <Text className="text-[14px] font-bold text-on-light">Go</Text>
                            )}
                          </Pressable>
                        </View>
                        {codeError && (
                          <Text className="mt-1 text-[13px] leading-[17px] text-danger">{codeError}</Text>
                        )}
                      </View>
                    ) : undefined
                  }
                />
              </Animated.View>
            </View>
          )}

          <Animated.View style={fadeRise(ctaAnim)}>
            {/* 29 Sept review — primary is always "Start now", never swapped
                for returning devices; signing in is the secondary. */}
            <Pressable
              onPress={startPrimary}
              className={`${compact ? "min-h-[46px]" : spacious ? "min-h-[54px]" : "min-h-[50px]"} items-center justify-center rounded-2xl bg-white`}
            >
              <Text className="text-[16px] font-bold text-on-light">
                {personalisedName ? "Claim my free account" : "Start now — it's free"}
              </Text>
            </Pressable>
            {/* Not green — green is money only (Part 2.1). */}
            <Text className={`${compact ? "mt-2" : spacious ? "mt-3" : "mt-2.5"} text-center text-[13px] text-white/75`}>
              Takes 2 minutes · No card required
            </Text>
            {/* Build Review 30 Nov — text links, not more buttons: Start now
                stays the one button under the code box. */}
            <View className={`${compact ? "mt-2" : spacious ? "mt-4" : "mt-3.5"} flex-row items-center justify-center gap-5`}>
              <Pressable
                onPress={goSignIn}
                hitSlop={8}
                className="min-h-[38px] justify-center"
                accessibilityRole="link"
              >
                <Text className="text-[14px] font-semibold text-white underline">I already have an account</Text>
              </Pressable>
              <Pressable
                onPress={() => router.push({ pathname: "/how-it-works", params: signUpParams })}
                hitSlop={8}
                className="min-h-[38px] justify-center"
                accessibilityRole="link"
              >
                <Text className="text-[14px] font-semibold text-brand-blue-lift">See how it works</Text>
              </Pressable>
            </View>
            {/* Single clean bottom row so everything fits above the fold without scrolling. */}
            <View className={`${compact ? "mt-1" : "mt-2"} flex-row items-center justify-center gap-2`}>
              <Text className="text-[13px] text-night-muted">Become a Verified Member</Text>
              <Text className="text-[13px] text-white/30">·</Text>
              {/* Build Review 3 §3 — the official badge, never typed text. */}
              <PoweredByStripe width={84} />
            </View>
          </Animated.View>
          </View>
        </ScrollView>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </View>
  );
}
