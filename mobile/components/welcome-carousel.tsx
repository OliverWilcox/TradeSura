import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  View,
  Text,
  ScrollView,
  Pressable,
  Animated,
  Easing,
  useWindowDimensions,
  type NativeSyntheticEvent,
  type NativeScrollEvent,
} from "react-native";
import Svg, {
  Circle,
  ClipPath,
  Defs,
  G,
  Line,
  LinearGradient as SvgGradient,
  Path,
  Polygon,
  RadialGradient,
  Rect,
  Stop,
  Text as SvgText,
} from "react-native-svg";
import {
  EXAMPLE_CUSTOMERS,
  EXAMPLE_PLAN_PENCE,
  formatPounds,
  yearlyPence,
} from "@/lib/earnings";

const AUTO_ADVANCE_MS = 5200;

const AnimatedCircle = Animated.createAnimatedComponent(Circle);
const AnimatedG = Animated.createAnimatedComponent(G);
const AnimatedPath = Animated.createAnimatedComponent(Path);
const AnimatedPolygon = Animated.createAnimatedComponent(Polygon);
const AnimatedRect = Animated.createAnimatedComponent(Rect);

/** Full-card seamless ambient radial glow — unique IDs per slide so iOS SVG defs never collide */
function CardAmbientGlow({
  id,
  primary,
  secondary,
}: {
  id: string;
  primary: string;
  secondary: string;
}) {
  return (
    <View
      pointerEvents="none"
      style={{ position: "absolute", top: 0, right: 0, bottom: 0, left: 0 }}
    >
      <Svg width="100%" height="100%" preserveAspectRatio="none" viewBox="0 0 360 120">
        <Defs>
          <RadialGradient id={`glowR-${id}`} cx="83%" cy="50%" r="58%">
            <Stop offset="0" stopColor={primary} stopOpacity="0.28" />
            <Stop offset="0.45" stopColor={primary} stopOpacity="0.1" />
            <Stop offset="0.82" stopColor={primary} stopOpacity="0" />
          </RadialGradient>
          <RadialGradient id={`glowL-${id}`} cx="14%" cy="14%" r="54%">
            <Stop offset="0" stopColor={secondary} stopOpacity="0.14" />
            <Stop offset="0.7" stopColor={secondary} stopOpacity="0" />
          </RadialGradient>
        </Defs>
        <Rect x="0" y="0" width="360" height="120" fill={`url(#glowR-${id})`} />
        <Rect x="0" y="0" width="360" height="120" fill={`url(#glowL-${id})`} />
      </Svg>
    </View>
  );
}

/**
 * New Slide 1 SVG — Choreographed Phone Hand-Over ("No selling needed"):
 * 1. Sleek floating iPhone outline with mini TradeSura plan card inside
 * 2. Pulsing tap-ripple ring over the Join bar
 * 3. Crisp emerald checkmark draws itself in a floating badge as customer signs up on the spot
 */
function HandoverIllustration({
  active,
  reduceMotion,
  size = 86,
}: {
  active: boolean;
  reduceMotion: boolean;
  size?: number;
}) {
  const cardPop = useRef(new Animated.Value(reduceMotion ? 1 : 0)).current;
  const checkAnim = useRef(new Animated.Value(reduceMotion ? 1 : 0)).current;
  const floatAnim = useRef(new Animated.Value(0)).current;
  const ripple1 = useRef(new Animated.Value(0)).current;
  const ripple2 = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (reduceMotion) {
      cardPop.setValue(1);
      checkAnim.setValue(1);
      floatAnim.setValue(0);
      ripple1.setValue(0);
      ripple2.setValue(0);
      return;
    }

    if (active) {
      cardPop.setValue(0);
      checkAnim.setValue(0);
      Animated.sequence([
        Animated.spring(cardPop, {
          toValue: 1,
          friction: 6.5,
          tension: 95,
          useNativeDriver: false,
        }),
        Animated.timing(checkAnim, {
          toValue: 1,
          duration: 380,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: false,
        }),
      ]).start();
    }

    const bob = Animated.loop(
      Animated.sequence([
        Animated.timing(floatAnim, { toValue: 1, duration: 1900, easing: Easing.inOut(Easing.sin), useNativeDriver: false }),
        Animated.timing(floatAnim, { toValue: 0, duration: 1900, easing: Easing.inOut(Easing.sin), useNativeDriver: false }),
      ]),
    );
    const r1 = Animated.loop(
      Animated.sequence([
        Animated.timing(ripple1, { toValue: 1, duration: 2100, easing: Easing.out(Easing.cubic), useNativeDriver: false }),
        Animated.timing(ripple1, { toValue: 0, duration: 0, useNativeDriver: false }),
      ]),
    );
    const r2 = Animated.loop(
      Animated.sequence([
        Animated.delay(1050),
        Animated.timing(ripple2, { toValue: 1, duration: 2100, easing: Easing.out(Easing.cubic), useNativeDriver: false }),
        Animated.timing(ripple2, { toValue: 0, duration: 0, useNativeDriver: false }),
      ]),
    );
    bob.start();
    r1.start();
    r2.start();
    return () => {
      bob.stop();
      r1.stop();
      r2.stop();
    };
  }, [active, reduceMotion, cardPop, checkAnim, floatAnim, ripple1, ripple2]);

  const phoneY = floatAnim.interpolate({ inputRange: [0, 1], outputRange: [1.5, -2.5] });
  const cardSlideY = cardPop.interpolate({ inputRange: [0, 1], outputRange: [8, 0] });
  const checkDash = checkAnim.interpolate({ inputRange: [0, 1], outputRange: [16, 0] });
  const badgeR = cardPop.interpolate({ inputRange: [0, 1], outputRange: [0, 11.5] });
  const r1R = ripple1.interpolate({ inputRange: [0, 1], outputRange: [11.5, 22] });
  const r1Op = ripple1.interpolate({ inputRange: [0, 0.25, 1], outputRange: [0, 0.45, 0] });
  const r2R = ripple2.interpolate({ inputRange: [0, 1], outputRange: [11.5, 22] });
  const r2Op = ripple2.interpolate({ inputRange: [0, 0.25, 1], outputRange: [0, 0.3, 0] });

  return (
    <Svg width={size} height={size} viewBox="0 0 88 88">
      <Defs>
        <SvgGradient id="phoneShell" x1="0" y1="0" x2="1" y2="1">
          <Stop offset="0" stopColor="#1B3963" />
          <Stop offset="1" stopColor="#0C1E38" />
        </SvgGradient>
        <SvgGradient id="miniPlanBar" x1="0" y1="0" x2="1" y2="0">
          <Stop offset="0" stopColor="#5FA3F0" />
          <Stop offset="1" stopColor="#3DD68C" />
        </SvgGradient>
      </Defs>

      <AnimatedG y={phoneY}>
        {/* Sleek phone frame */}
        <Rect
          x="19"
          y="10"
          width="42"
          height="68"
          rx="10"
          fill="url(#phoneShell)"
          stroke="rgba(122,184,255,0.68)"
          strokeWidth="1.5"
        />
        {/* Dynamic island pill */}
        <Rect x="34" y="15" width="12" height="2.8" rx="1.4" fill="rgba(255,255,255,0.28)" />

        {/* Mini care-plan card inside the phone screen */}
        <AnimatedG y={cardSlideY} opacity={cardPop}>
          <Rect
            x="24"
            y="24"
            width="32"
            height="34"
            rx="6"
            fill="#0B1A2E"
            stroke="rgba(255,255,255,0.16)"
            strokeWidth="1"
          />
          <Rect x="28" y="29" width="14" height="2.8" rx="1.4" fill="#5FA3F0" />
          <Rect x="28" y="34.5" width="22" height="2.4" rx="1.2" fill="rgba(255,255,255,0.75)" />
          <Rect x="28" y="39.5" width="17" height="2.4" rx="1.2" fill="rgba(255,255,255,0.45)" />
          {/* Mini Join pill inside phone */}
          <Rect x="28" y="47" width="24" height="7" rx="3.5" fill="url(#miniPlanBar)" />
        </AnimatedG>

        {/* Home bar */}
        <Rect x="33" y="71" width="14" height="2.2" rx="1.1" fill="rgba(255,255,255,0.28)" />
      </AnimatedG>

      {/* Floating verified-signup badge with dual tap ripples */}
      <AnimatedCircle cx="64" cy="28" r={r1R} fill="none" stroke="#3DD68C" strokeWidth="1.3" opacity={r1Op} />
      <AnimatedCircle cx="64" cy="28" r={r2R} fill="none" stroke="#5FA3F0" strokeWidth="1" opacity={r2Op} />
      <AnimatedCircle cx="64" cy="28" r={badgeR} fill="#3DD68C" stroke="#0C1D35" strokeWidth="2.2" />
      <AnimatedPath
        d="M59.2 28.2 L62.5 31.4 L69 24.8"
        fill="none"
        stroke="#0B1A2E"
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeDasharray="16 16"
        strokeDashoffset={checkDash}
      />
    </Svg>
  );
}

/**
 * Slide 2 SVG — Choreographed Earnings Opening:
 * 4 staggered bars under a 3-stop S-curve, milestone dots, dual sparkles & spring £ medallion.
 */
function EarningsIllustration({
  active,
  reduceMotion,
  size = 86,
}: {
  active: boolean;
  reduceMotion: boolean;
  size?: number;
}) {
  const b1 = useRef(new Animated.Value(reduceMotion ? 1 : 0)).current;
  const b2 = useRef(new Animated.Value(reduceMotion ? 1 : 0)).current;
  const b3 = useRef(new Animated.Value(reduceMotion ? 1 : 0)).current;
  const b4 = useRef(new Animated.Value(reduceMotion ? 1 : 0)).current;
  const curve = useRef(new Animated.Value(reduceMotion ? 1 : 0)).current;
  const coinPop = useRef(new Animated.Value(reduceMotion ? 1 : 0)).current;
  const floatAnim = useRef(new Animated.Value(0)).current;
  const pulse1 = useRef(new Animated.Value(0)).current;
  const pulse2 = useRef(new Animated.Value(0)).current;
  const sparkAnim = useRef(new Animated.Value(0)).current;

  const curveLen = 96;

  useEffect(() => {
    if (reduceMotion) {
      [b1, b2, b3, b4, curve, coinPop].forEach((v) => v.setValue(1));
      floatAnim.setValue(0);
      pulse1.setValue(0);
      pulse2.setValue(0);
      sparkAnim.setValue(0.6);
      return;
    }

    if (active) {
      [b1, b2, b3, b4, curve, coinPop].forEach((v) => v.setValue(0));
      Animated.parallel([
        Animated.stagger(75, [
          Animated.timing(b1, { toValue: 1, duration: 420, easing: Easing.out(Easing.back(1.2)), useNativeDriver: false }),
          Animated.timing(b2, { toValue: 1, duration: 420, easing: Easing.out(Easing.back(1.2)), useNativeDriver: false }),
          Animated.timing(b3, { toValue: 1, duration: 420, easing: Easing.out(Easing.back(1.2)), useNativeDriver: false }),
          Animated.timing(b4, { toValue: 1, duration: 420, easing: Easing.out(Easing.back(1.2)), useNativeDriver: false }),
        ]),
        Animated.sequence([
          Animated.delay(140),
          Animated.timing(curve, { toValue: 1, duration: 760, easing: Easing.out(Easing.cubic), useNativeDriver: false }),
        ]),
        Animated.sequence([
          Animated.delay(420),
          Animated.spring(coinPop, { toValue: 1, friction: 6, tension: 110, useNativeDriver: false }),
        ]),
      ]).start();
    }

    const bob = Animated.loop(
      Animated.sequence([
        Animated.timing(floatAnim, { toValue: 1, duration: 1850, easing: Easing.inOut(Easing.sin), useNativeDriver: false }),
        Animated.timing(floatAnim, { toValue: 0, duration: 1850, easing: Easing.inOut(Easing.sin), useNativeDriver: false }),
      ]),
    );
    const r1 = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse1, { toValue: 1, duration: 2200, easing: Easing.out(Easing.cubic), useNativeDriver: false }),
        Animated.timing(pulse1, { toValue: 0, duration: 0, useNativeDriver: false }),
      ]),
    );
    const r2 = Animated.loop(
      Animated.sequence([
        Animated.delay(1100),
        Animated.timing(pulse2, { toValue: 1, duration: 2200, easing: Easing.out(Easing.cubic), useNativeDriver: false }),
        Animated.timing(pulse2, { toValue: 0, duration: 0, useNativeDriver: false }),
      ]),
    );
    const twinkle = Animated.loop(
      Animated.sequence([
        Animated.timing(sparkAnim, { toValue: 1, duration: 1300, easing: Easing.inOut(Easing.sin), useNativeDriver: false }),
        Animated.timing(sparkAnim, { toValue: 0, duration: 1300, easing: Easing.inOut(Easing.sin), useNativeDriver: false }),
      ]),
    );
    bob.start();
    r1.start();
    r2.start();
    twinkle.start();
    return () => {
      bob.stop();
      r1.stop();
      r2.stop();
      twinkle.stop();
    };
  }, [active, reduceMotion, b1, b2, b3, b4, curve, coinPop, floatAnim, pulse1, pulse2, sparkAnim]);

  const base = 74;
  const bar = (v: Animated.Value, h: number) => ({
    height: v.interpolate({ inputRange: [0, 1], outputRange: [0, h] }),
    y: v.interpolate({ inputRange: [0, 1], outputRange: [base, base - h] }),
  });
  const m1 = bar(b1, 10);
  const m2 = bar(b2, 18);
  const m3 = bar(b3, 27);
  const m4 = bar(b4, 37);

  const dashOffset = curve.interpolate({ inputRange: [0, 1], outputRange: [curveLen, 0] });
  const areaOpacity = curve.interpolate({ inputRange: [0, 0.35, 1], outputRange: [0, 0.3, 1] });
  const node2R = curve.interpolate({ inputRange: [0, 0.4, 0.72, 1], outputRange: [0, 0, 4.1, 3.2] });
  const coinR = coinPop.interpolate({ inputRange: [0, 1], outputRange: [0, 13.5] });
  const coinInnerR = coinPop.interpolate({ inputRange: [0, 1], outputRange: [0, 10.2] });
  const coinY = floatAnim.interpolate({ inputRange: [0, 1], outputRange: [0, -3] });
  const r1Radius = pulse1.interpolate({ inputRange: [0, 1], outputRange: [13.5, 25] });
  const r1Opacity = pulse1.interpolate({ inputRange: [0, 0.22, 1], outputRange: [0, 0.44, 0] });
  const r2Radius = pulse2.interpolate({ inputRange: [0, 1], outputRange: [13.5, 25] });
  const r2Opacity = pulse2.interpolate({ inputRange: [0, 0.22, 1], outputRange: [0, 0.32, 0] });
  const spark1Op = sparkAnim.interpolate({ inputRange: [0, 1], outputRange: [0.25, 0.95] });
  const spark2Op = sparkAnim.interpolate({ inputRange: [0, 1], outputRange: [0.9, 0.2] });

  return (
    <Svg width={size} height={size} viewBox="0 0 88 88">
      <Defs>
        <SvgGradient id="earnArea2" x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor="#3DD68C" stopOpacity="0.28" />
          <Stop offset="1" stopColor="#3DD68C" stopOpacity="0" />
        </SvgGradient>
        <SvgGradient id="earnStroke2" x1="0" y1="1" x2="1" y2="0">
          <Stop offset="0" stopColor="#5FA3F0" />
          <Stop offset="0.55" stopColor="#4BC5BD" />
          <Stop offset="1" stopColor="#3DD68C" />
        </SvgGradient>
      </Defs>

      <Line x1="10" y1="54" x2="76" y2="54" stroke="rgba(255,255,255,0.06)" strokeWidth="1" strokeDasharray="2 3" />
      <Line x1="10" y1="36" x2="76" y2="36" stroke="rgba(255,255,255,0.06)" strokeWidth="1" strokeDasharray="2 3" />

      <AnimatedRect x="15" y={m1.y} width="7" height={m1.height} rx="2.5" fill="#5FA3F0" opacity={0.22} />
      <AnimatedRect x="29" y={m2.y} width="7" height={m2.height} rx="2.5" fill="#5FA3F0" opacity={0.26} />
      <AnimatedRect x="43" y={m3.y} width="7" height={m3.height} rx="2.5" fill="#4BC5BD" opacity={0.28} />
      <AnimatedRect x="57" y={m4.y} width="7" height={m4.height} rx="2.5" fill="#3DD68C" opacity={0.32} />

      <Line x1="10" y1={base} x2="76" y2={base} stroke="rgba(255,255,255,0.22)" strokeWidth="1.3" strokeLinecap="round" />

      <AnimatedPath
        d="M12 64 C 24 61, 31 51, 42 46 C 52 42, 57 34, 62 27 L 62 74 L 12 74 Z"
        fill="url(#earnArea2)"
        opacity={areaOpacity}
      />

      <AnimatedPath
        d="M12 64 C 24 61, 31 51, 42 46 C 52 42, 57 34, 62 27"
        fill="none"
        stroke="url(#earnStroke2)"
        strokeWidth="3"
        strokeLinecap="round"
        strokeDasharray={`${curveLen} ${curveLen}`}
        strokeDashoffset={dashOffset}
      />

      <Circle cx="12" cy="64" r="2.8" fill="#5FA3F0" />
      <AnimatedCircle cx="42" cy="46" r={node2R} fill="#7AB8FF" stroke="#0B1A2E" strokeWidth="1.3" />

      <AnimatedPath
        d="M24 22 L25.3 25.4 L28.7 26.7 L25.3 28 L24 31.4 L22.7 28 L19.3 26.7 L22.7 25.4 Z"
        fill="#7AB8FF"
        opacity={spark1Op}
      />
      <AnimatedPath
        d="M36 14 L36.9 16.2 L39.1 17.1 L36.9 18 L36 20.2 L35.1 18 L32.9 17.1 L35.1 16.2 Z"
        fill="#3DD68C"
        opacity={spark2Op}
      />

      <AnimatedG y={coinY}>
        <AnimatedCircle cx="60" cy="27" r={r1Radius} fill="none" stroke="#3DD68C" strokeWidth="1.3" opacity={r1Opacity} />
        <AnimatedCircle cx="60" cy="27" r={r2Radius} fill="none" stroke="#3DD68C" strokeWidth="1" opacity={r2Opacity} />
        <AnimatedCircle cx="60" cy="27" r={coinR} fill="#0B1A2E" stroke="#3DD68C" strokeWidth="2" />
        <AnimatedCircle cx="60" cy="27" r={coinInnerR} fill="none" stroke="rgba(61,214,140,0.3)" strokeWidth="1" />
        <SvgText
          x="60"
          y="32.2"
          textAnchor="middle"
          fill="#3DD68C"
          fontSize="15"
          fontWeight="800"
          fontFamily="system-ui, -apple-system, sans-serif"
        >
          £
        </SvgText>
      </AnimatedG>
    </Svg>
  );
}

/**
 * Slide 2 SVG — Choreographed Import & One-Tap Send Opening:
 * 3-card fanned deck, sequential green checkmarks & sonar send badge.
 */
function ImportBookIllustration({
  active,
  reduceMotion,
  size = 86,
}: {
  active: boolean;
  reduceMotion: boolean;
  size?: number;
}) {
  const fanAnim = useRef(new Animated.Value(reduceMotion ? 1 : 0)).current;
  const check1 = useRef(new Animated.Value(reduceMotion ? 1 : 0)).current;
  const check2 = useRef(new Animated.Value(reduceMotion ? 1 : 0)).current;
  const check3 = useRef(new Animated.Value(reduceMotion ? 1 : 0)).current;
  const badgePop = useRef(new Animated.Value(reduceMotion ? 1 : 0)).current;
  const pulse1 = useRef(new Animated.Value(0)).current;
  const pulse2 = useRef(new Animated.Value(0)).current;
  const floatAnim = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (reduceMotion) {
      [fanAnim, check1, check2, check3, badgePop].forEach((v) => v.setValue(1));
      pulse1.setValue(0);
      pulse2.setValue(0);
      floatAnim.setValue(0);
      return;
    }

    if (active) {
      [fanAnim, check1, check2, check3, badgePop].forEach((v) => v.setValue(0));
      Animated.parallel([
        Animated.timing(fanAnim, {
          toValue: 1,
          duration: 580,
          easing: Easing.out(Easing.back(1.35)),
          useNativeDriver: false,
        }),
        Animated.sequence([
          Animated.delay(180),
          Animated.stagger(130, [
            Animated.timing(check1, { toValue: 1, duration: 280, easing: Easing.out(Easing.cubic), useNativeDriver: false }),
            Animated.timing(check2, { toValue: 1, duration: 280, easing: Easing.out(Easing.cubic), useNativeDriver: false }),
            Animated.timing(check3, { toValue: 1, duration: 280, easing: Easing.out(Easing.cubic), useNativeDriver: false }),
          ]),
        ]),
        Animated.sequence([
          Animated.delay(360),
          Animated.spring(badgePop, { toValue: 1, friction: 6, tension: 115, useNativeDriver: false }),
        ]),
      ]).start();
    }

    const r1 = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse1, { toValue: 1, duration: 2000, easing: Easing.out(Easing.cubic), useNativeDriver: false }),
        Animated.timing(pulse1, { toValue: 0, duration: 0, useNativeDriver: false }),
      ]),
    );
    const r2 = Animated.loop(
      Animated.sequence([
        Animated.delay(1000),
        Animated.timing(pulse2, { toValue: 1, duration: 2000, easing: Easing.out(Easing.cubic), useNativeDriver: false }),
        Animated.timing(pulse2, { toValue: 0, duration: 0, useNativeDriver: false }),
      ]),
    );
    const bob = Animated.loop(
      Animated.sequence([
        Animated.timing(floatAnim, { toValue: 1, duration: 1650, easing: Easing.inOut(Easing.sin), useNativeDriver: false }),
        Animated.timing(floatAnim, { toValue: 0, duration: 1650, easing: Easing.inOut(Easing.sin), useNativeDriver: false }),
      ]),
    );
    if (active) {
      r1.start();
      r2.start();
      bob.start();
    }
    return () => {
      r1.stop();
      r2.stop();
      bob.stop();
    };
  }, [active, reduceMotion, fanAnim, check1, check2, check3, badgePop, pulse1, pulse2, floatAnim]);

  const backX = fanAnim.interpolate({ inputRange: [0, 1], outputRange: [8, 0] });
  const midX = fanAnim.interpolate({ inputRange: [0, 1], outputRange: [4, 0] });
  const c1Dash = check1.interpolate({ inputRange: [0, 1], outputRange: [10, 0] });
  const c2Dash = check2.interpolate({ inputRange: [0, 1], outputRange: [10, 0] });
  const c3Dash = check3.interpolate({ inputRange: [0, 1], outputRange: [10, 0] });
  const badgeR = badgePop.interpolate({ inputRange: [0, 1], outputRange: [0, 12.5] });
  const wave1R = pulse1.interpolate({ inputRange: [0, 1], outputRange: [12.5, 25] });
  const wave1Op = pulse1.interpolate({ inputRange: [0, 0.22, 1], outputRange: [0, 0.5, 0] });
  const wave2R = pulse2.interpolate({ inputRange: [0, 1], outputRange: [12.5, 25] });
  const wave2Op = pulse2.interpolate({ inputRange: [0, 0.22, 1], outputRange: [0, 0.34, 0] });
  const badgeY = floatAnim.interpolate({ inputRange: [0, 1], outputRange: [0, -3] });

  return (
    <Svg width={size} height={size} viewBox="0 0 88 88">
      <AnimatedG x={backX}>
        <G transform="rotate(-12 38 48)">
          <Rect x="13" y="24" width="40" height="46" rx="9" fill="#132A4A" stroke="rgba(95,163,240,0.22)" strokeWidth="1" />
        </G>
      </AnimatedG>
      <AnimatedG x={midX}>
        <G transform="rotate(-6 38 48)">
          <Rect x="16" y="22" width="41" height="46" rx="9" fill="#17335A" stroke="rgba(122,184,255,0.38)" strokeWidth="1.1" />
        </G>
      </AnimatedG>

      <Rect
        x="19"
        y="21"
        width="43"
        height="48"
        rx="9"
        fill="#0E223D"
        stroke="rgba(122,184,255,0.68)"
        strokeWidth="1.4"
      />

      <Circle cx="28" cy="33" r="3.4" fill="#5FA3F0" />
      <Rect x="35" y="31.3" width="14" height="3.4" rx="1.7" fill="rgba(255,255,255,0.88)" />
      <AnimatedPath
        d="M52.5 33 L54.3 34.8 L57.5 31.2"
        fill="none"
        stroke="#3DD68C"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeDasharray="10 10"
        strokeDashoffset={c1Dash}
      />

      <Circle cx="28" cy="45" r="3.4" fill="#3DD68C" />
      <Rect x="35" y="43.3" width="12" height="3.4" rx="1.7" fill="rgba(255,255,255,0.7)" />
      <AnimatedPath
        d="M52.5 45 L54.3 46.8 L57.5 43.2"
        fill="none"
        stroke="#3DD68C"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeDasharray="10 10"
        strokeDashoffset={c2Dash}
      />

      <Circle cx="28" cy="57" r="3.4" fill="#7AB8FF" />
      <Rect x="35" y="55.3" width="14" height="3.4" rx="1.7" fill="rgba(255,255,255,0.52)" />
      <AnimatedPath
        d="M52.5 57 L54.3 58.8 L57.5 55.2"
        fill="none"
        stroke="#3DD68C"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeDasharray="10 10"
        strokeDashoffset={c3Dash}
      />

      <AnimatedG y={badgeY}>
        <AnimatedCircle cx="64" cy="25" r={wave1R} fill="none" stroke="#5FA3F0" strokeWidth="1.4" opacity={wave1Op} />
        <AnimatedCircle cx="64" cy="25" r={wave2R} fill="none" stroke="#3DD68C" strokeWidth="1.1" opacity={wave2Op} />
        <AnimatedCircle cx="64" cy="25" r={badgeR} fill="#5FA3F0" />
        <AnimatedPath
          d="M59 25.3 L68.5 21 L65.1 30.2 L63.2 26.6 Z"
          fill="#0B1A2E"
          opacity={badgePop}
        />
      </AnimatedG>
    </Svg>
  );
}

/**
 * Slide 3 SVG — Choreographed 80% Payout Ring Opening:
 * Orbiting dashed outer track, layered glowing 80% gradient arc, comet tip & checkmark inside.
 */
function PayoutRingIllustration({
  active,
  reduceMotion,
  size = 86,
}: {
  active: boolean;
  reduceMotion: boolean;
  size?: number;
}) {
  const sweepAnim = useRef(new Animated.Value(reduceMotion ? 1 : 0)).current;
  const checkAnim = useRef(new Animated.Value(reduceMotion ? 1 : 0)).current;
  const orbitAnim = useRef(new Animated.Value(0)).current;
  const glowAnim = useRef(new Animated.Value(0)).current;

  const r = 28;
  const circ = 2 * Math.PI * r;
  const eightyLen = circ * 0.8;

  useEffect(() => {
    if (reduceMotion) {
      sweepAnim.setValue(1);
      checkAnim.setValue(1);
      orbitAnim.setValue(0);
      glowAnim.setValue(0.5);
      return;
    }
    if (active) {
      sweepAnim.setValue(0);
      checkAnim.setValue(0);
      Animated.sequence([
        Animated.timing(sweepAnim, {
          toValue: 1,
          duration: 880,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: false,
        }),
        Animated.timing(checkAnim, {
          toValue: 1,
          duration: 300,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: false,
        }),
      ]).start();
    }
    const orbit = Animated.loop(
      Animated.timing(orbitAnim, {
        toValue: 1,
        duration: 18000,
        easing: Easing.linear,
        useNativeDriver: false,
      }),
    );
    const pulse = Animated.loop(
      Animated.sequence([
        Animated.timing(glowAnim, { toValue: 1, duration: 1550, easing: Easing.inOut(Easing.sin), useNativeDriver: false }),
        Animated.timing(glowAnim, { toValue: 0, duration: 1550, easing: Easing.inOut(Easing.sin), useNativeDriver: false }),
      ]),
    );
    orbit.start();
    pulse.start();
    return () => {
      orbit.stop();
      pulse.stop();
    };
  }, [active, reduceMotion, sweepAnim, checkAnim, orbitAnim, glowAnim]);

  const dashOffset = sweepAnim.interpolate({ inputRange: [0, 1], outputRange: [circ, circ - eightyLen] });
  const orbitDash = orbitAnim.interpolate({ inputRange: [0, 1], outputRange: [0, -226] });
  const outerOpacity = glowAnim.interpolate({ inputRange: [0, 1], outputRange: [0.22, 0.55] });
  const tipHaloR = glowAnim.interpolate({ inputRange: [0, 1], outputRange: [5.5, 8.5] });
  const tipOp = sweepAnim.interpolate({ inputRange: [0, 0.85, 1], outputRange: [0, 0, 1] });
  const checkDash = checkAnim.interpolate({ inputRange: [0, 1], outputRange: [12, 0] });

  const endAngle = ((-90 + 288) * Math.PI) / 180;
  const tipX = 44 + r * Math.cos(endAngle);
  const tipY = 44 + r * Math.sin(endAngle);

  return (
    <Svg width={size} height={size} viewBox="0 0 88 88">
      <Defs>
        <SvgGradient id="payoutArc2" x1="0" y1="0" x2="1" y2="1">
          <Stop offset="0" stopColor="#3DD68C" />
          <Stop offset="0.55" stopColor="#4BC5BD" />
          <Stop offset="1" stopColor="#5FA3F0" />
        </SvgGradient>
      </Defs>

      <AnimatedCircle
        cx="44"
        cy="44"
        r="36"
        fill="none"
        stroke="#3DD68C"
        strokeWidth="1.2"
        strokeDasharray="3.5 6.5"
        strokeDashoffset={orbitDash}
        opacity={outerOpacity}
      />

      <Circle cx="44" cy="44" r="21" fill="none" stroke="rgba(255,255,255,0.09)" strokeWidth="1" />
      <Circle cx="44" cy="44" r={r} fill="none" stroke="rgba(255,255,255,0.14)" strokeWidth="6.5" />

      <G transform="rotate(-90 44 44)">
        <AnimatedCircle
          cx="44"
          cy="44"
          r={r}
          fill="none"
          stroke="#3DD68C"
          strokeWidth="11"
          strokeLinecap="round"
          strokeDasharray={`${circ} ${circ}`}
          strokeDashoffset={dashOffset}
          opacity={0.16}
        />
        <AnimatedCircle
          cx="44"
          cy="44"
          r={r}
          fill="none"
          stroke="url(#payoutArc2)"
          strokeWidth="6.5"
          strokeLinecap="round"
          strokeDasharray={`${circ} ${circ}`}
          strokeDashoffset={dashOffset}
        />
      </G>

      <AnimatedCircle
        cx={tipX}
        cy={tipY}
        r={tipHaloR}
        fill="#3DD68C"
        opacity={tipOp.interpolate({ inputRange: [0, 1], outputRange: [0, 0.36] })}
      />
      <AnimatedCircle cx={tipX} cy={tipY} r="3.4" fill="#FFFFFF" opacity={tipOp} />

      <SvgText
        x="44"
        y="46.5"
        textAnchor="middle"
        fill="#3DD68C"
        fontSize="16"
        fontWeight="800"
        fontFamily="system-ui, -apple-system, sans-serif"
      >
        80%
      </SvgText>
      <AnimatedPath
        d="M40.5 54 L43 56.5 L48 51.5"
        fill="none"
        stroke="#7AB8FF"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeDasharray="12 12"
        strokeDashoffset={checkDash}
      />
    </Svg>
  );
}

/**
 * OP-1 inspired wireframe Envelope SVG — Slow, Floaty 3D Loop:
 * - Pure crisp white vector linework, card-matched #0C1D35 occlusion
 * - Gently angled diagonally (-7° Z, 8° X) with a very slow, weightless 3D sway (-24° ↔ +16° Y)
 * - Silky sine-eased flap open → paper floats up → calm hold → paper floats back in (clipped inside pocket) → flap closes
 */
export function EnvelopeIllustration({
  active = true,
  reduceMotion = false,
  size = 42,
  tone = "dark",
}: {
  active?: boolean;
  reduceMotion?: boolean;
  size?: number;
  /** "light" = navy wireframe on white card; "dark" = white wireframe on navy card. */
  tone?: "dark" | "light";
}) {
  const swayAnim = useRef(new Animated.Value(0)).current;
  const floatAnim = useRef(new Animated.Value(0)).current;
  const flapAnim = useRef(new Animated.Value(reduceMotion ? 1 : 0)).current;
  const cardRise = useRef(new Animated.Value(reduceMotion ? 1 : 0)).current;

  useEffect(() => {
    if (reduceMotion || !active) {
      swayAnim.setValue(0.5);
      floatAnim.setValue(0.5);
      flapAnim.setValue(1);
      cardRise.setValue(1);
      return;
    }

    swayAnim.setValue(0);
    floatAnim.setValue(0);
    flapAnim.setValue(0);
    cardRise.setValue(0);

    // Very slow, gentle 3D sway from slightly side-on (-24°) to softly angled (+16°)
    const swayLoop = Animated.loop(
      Animated.sequence([
        Animated.timing(swayAnim, { toValue: 1, duration: 3600, easing: Easing.inOut(Easing.sin), useNativeDriver: false }),
        Animated.timing(swayAnim, { toValue: 0, duration: 3600, easing: Easing.inOut(Easing.sin), useNativeDriver: false }),
      ]),
    );

    // Matching slow weightless vertical float
    const floatLoop = Animated.loop(
      Animated.sequence([
        Animated.timing(floatAnim, { toValue: 1, duration: 2800, easing: Easing.inOut(Easing.sin), useNativeDriver: false }),
        Animated.timing(floatAnim, { toValue: 0, duration: 2800, easing: Easing.inOut(Easing.sin), useNativeDriver: false }),
      ]),
    );

    // Silky, unhurried open → paper floats out → hold → paper floats in → close loop
    const cycle = Animated.loop(
      Animated.sequence([
        Animated.delay(900),
        Animated.timing(flapAnim, {
          toValue: 1,
          duration: 750,
          easing: Easing.inOut(Easing.sin),
          useNativeDriver: false,
        }),
        Animated.timing(cardRise, {
          toValue: 1,
          duration: 850,
          easing: Easing.inOut(Easing.sin),
          useNativeDriver: false,
        }),
        Animated.delay(1800),
        Animated.timing(cardRise, {
          toValue: 0,
          duration: 850,
          easing: Easing.inOut(Easing.sin),
          useNativeDriver: false,
        }),
        Animated.timing(flapAnim, {
          toValue: 0,
          duration: 750,
          easing: Easing.inOut(Easing.sin),
          useNativeDriver: false,
        }),
        Animated.delay(1100),
      ]),
    );

    swayLoop.start();
    floatLoop.start();
    cycle.start();
    return () => {
      swayLoop.stop();
      floatLoop.stop();
      cycle.stop();
    };
  }, [active, reduceMotion, swayAnim, floatAnim, flapAnim, cardRise]);

  // Subtle, dreamy 3D sway + vertical float
  const rotY = swayAnim.interpolate({ inputRange: [0, 1], outputRange: ["-24deg", "16deg"] });
  const floatY = floatAnim.interpolate({ inputRange: [0, 1], outputRange: [1.5, -2] });

  // Smooth cross-dissolve between closed and open flap with gentle floaty lift
  const closedFlapOp = flapAnim.interpolate({ inputRange: [0, 0.55], outputRange: [1, 0], extrapolate: "clamp" });
  const closedFlapY = flapAnim.interpolate({ inputRange: [0, 0.55], outputRange: [0, -2.5], extrapolate: "clamp" });
  const openFlapOp = flapAnim.interpolate({ inputRange: [0.35, 1], outputRange: [0, 1], extrapolate: "clamp" });
  const openFlapY = flapAnim.interpolate({ inputRange: [0.35, 1], outputRange: [3, 0], extrapolate: "clamp" });

  // Paper sheet height=18 (y=11..29 when open, y=21..39 when tucked inside) — never pokes below y=39.5!
  const cardY = cardRise.interpolate({ inputRange: [0, 1], outputRange: [10, 0] });
  const cardOp = cardRise.interpolate({ inputRange: [0, 0.2, 1], outputRange: [0, 1, 1] });

  const isLight = tone === "light";
  const BG = isLight ? "#FFFFFF" : "#0C1D35"; // Exact card background for clean hidden-line occlusion
  const INK = isLight ? "#0B1A2E" : "#FFFFFF";
  const INK_MID = isLight ? "rgba(11,26,46,0.55)" : "rgba(255,255,255,0.65)";
  const INK_SOFT = isLight ? "rgba(11,26,46,0.32)" : "rgba(255,255,255,0.45)";

  return (
    <Animated.View
      style={{
        width: size,
        height: size,
        transform: reduceMotion
          ? []
          : [
              { perspective: 340 },
              { translateY: floatY },
              { rotateZ: "-7deg" },
              { rotateX: "8deg" },
              { rotateY: rotY },
            ],
      }}
    >
      <Svg width={size} height={size} viewBox="0 0 48 48">
        <Defs>
          {/* Hard clip at envelope bottom (y=39) so the paper can never poke out underneath */}
          <ClipPath id={`envPaperClip-${tone}`}>
            <Rect x="7" y="0" width="34" height="39" />
          </ClipPath>
        </Defs>

        {/* Opened wireframe top flap */}
        <AnimatedG opacity={openFlapOp} y={openFlapY}>
          <Polygon
            points="7,19 24,7 41,19"
            fill={BG}
            stroke={INK}
            strokeWidth="1.4"
            strokeLinejoin="round"
          />
        </AnimatedG>

        {/* Minimalist OP-1 paper sheet strictly clipped inside the envelope bounds */}
        <G clipPath={`url(#envPaperClip-${tone})`}>
          <AnimatedG y={cardY} opacity={cardOp}>
            <Rect
              x="13"
              y="11"
              width="22"
              height="18"
              rx="2"
              fill={BG}
              stroke={INK}
              strokeWidth="1.35"
            />
            <Line x1="17" y1="16" x2="27" y2="16" stroke={INK} strokeWidth="1.3" strokeLinecap="round" />
            <Line x1="17" y1="20" x2="31" y2="20" stroke={INK_MID} strokeWidth="1.2" strokeLinecap="round" />
            <Line x1="17" y1="24" x2="25" y2="24" stroke={INK_SOFT} strokeWidth="1.2" strokeLinecap="round" />
          </AnimatedG>
        </G>

        {/* Front wireframe envelope pocket (occludes lower half of paper cleanly) */}
        <Path
          d="M7 19 L24 31 L41 19 L41 37 C41 38.5 39.8 39.5 38.5 39.5 L9.5 39.5 C8.2 39.5 7 38.5 7 37 Z"
          fill={BG}
          stroke={INK}
          strokeWidth="1.45"
          strokeLinejoin="round"
        />
        <Line x1="8" y1="38.5" x2="18.5" y2="27.5" stroke={INK_SOFT} strokeWidth="1.1" strokeLinecap="round" />
        <Line x1="40" y1="38.5" x2="29.5" y2="27.5" stroke={INK_SOFT} strokeWidth="1.1" strokeLinecap="round" />

        {/* Closed wireframe flap */}
        <AnimatedG opacity={closedFlapOp} y={closedFlapY}>
          <Polygon
            points="7,19 24,31 41,19"
            fill={BG}
            stroke={INK}
            strokeWidth="1.45"
            strokeLinejoin="round"
          />
        </AnimatedG>
      </Svg>
    </Animated.View>
  );
}

/**
 * 2026 dark-glass auto-sliding carousel for the W0 welcome screen.
 * - Consistent editorial typography & padding across all 3 showcase slides
 * - Scroll-linked parallax depth + instant manual swipe tracking
 * - Tactile squish-and-spring morphing progress pills while dragging/swiping
 */
export function WelcomeCarousel({
  reduceMotion = false,
  compact: compactProp,
  spacious: spaciousProp,
  codeSlide,
  pauseAuto = false,
}: {
  reduceMotion?: boolean;
  compact?: boolean;
  spacious?: boolean;
  codeSlide?: ReactNode;
  pauseAuto?: boolean;
}) {
  const { width: winWidth, height: winHeight } = useWindowDimensions();
  const compact = compactProp ?? (winHeight < 700 || winWidth < 380);
  const spacious = spaciousProp ?? (!compact && winHeight >= 860);
  const hasCodeSlide = Boolean(codeSlide);
  // When this is the only card on screen (letter box embedded), make it slightly
  // taller and scale smoothly down with viewport height to 108px on the smallest screens.
  const cardHeight = hasCodeSlide
    ? Math.round(Math.max(108, Math.min(134, winHeight * 0.21)))
    : compact
      ? 108
      : spacious
        ? 124
        : 116;
  const svgSize = hasCodeSlide
    ? Math.round(Math.max(76, Math.min(90, winHeight * 0.135)))
    : compact
      ? 76
      : spacious
        ? 90
        : 84;
  const slideCount = hasCodeSlide ? 5 : 4;
  const offset = hasCodeSlide ? 1 : 0;

  const scrollRef = useRef<ScrollView>(null);
  const scrollX = useRef(new Animated.Value(0)).current;
  const progressAnim = useRef(new Animated.Value(0)).current;
  // Volume-preserving squash & stretch driven by landing on a new slide:
  // 0 = stretched/squished mid-travel -> 1 = vertical rebound bulge -> 2 = rest
  const landBounce = useRef(new Animated.Value(2)).current;
  const [width, setWidth] = useState(0);
  const [index, setIndex] = useState(0);
  const [dragging, setDragging] = useState(false);

  const isPaused = dragging || pauseAuto;

  // Keep active index synced instantaneously as the user drags or trackpad-scrolls
  useEffect(() => {
    if (width <= 0) return;
    const sub = scrollX.addListener(({ value }) => {
      const nearest = Math.round(value / width);
      if (nearest >= 0 && nearest < slideCount) {
        setIndex((prev) => (prev === nearest ? prev : nearest));
      }
    });
    return () => scrollX.removeListener(sub);
  }, [scrollX, width, slideCount]);

  // Volume-preserving elastic rebound ONLY on the newly active pill + SVG
  const firstMount = useRef(true);
  useEffect(() => {
    if (firstMount.current) {
      firstMount.current = false;
      return;
    }
    if (reduceMotion) {
      landBounce.setValue(2);
      return;
    }
    landBounce.stopAnimation();
    landBounce.setValue(0);
    Animated.sequence([
      Animated.timing(landBounce, {
        toValue: 1,
        duration: 130,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: false,
      }),
      Animated.spring(landBounce, {
        toValue: 2,
        friction: 7.5,
        tension: 150,
        useNativeDriver: false,
      }),
    ]).start();
  }, [index, reduceMotion, landBounce]);

  const goTo = (next: number) => {
    const clamped = ((next % slideCount) + slideCount) % slideCount;
    setIndex(clamped);
    if (width > 0) {
      scrollRef.current?.scrollTo({ x: clamped * width, animated: !reduceMotion });
    }
  };

  useEffect(() => {
    progressAnim.stopAnimation();
    if (reduceMotion || isPaused || width === 0) {
      progressAnim.setValue(0);
      return;
    }
    progressAnim.setValue(0);
    const anim = Animated.timing(progressAnim, {
      toValue: 1,
      duration: AUTO_ADVANCE_MS,
      easing: Easing.linear,
      useNativeDriver: false,
    });
    anim.start(({ finished }) => {
      if (!finished) return;
      setIndex((prev) => {
        const next = (prev + 1) % slideCount;
        scrollRef.current?.scrollTo({ x: next * width, animated: true });
        return next;
      });
    });
    return () => anim.stop();
  }, [index, reduceMotion, isPaused, width, slideCount, progressAnim]);

  function onScrollEnd(e: NativeSyntheticEvent<NativeScrollEvent>) {
    if (width <= 0) return;
    const next = Math.round(e.nativeEvent.contentOffset.x / width);
    if (next >= 0 && next < slideCount) setIndex(next);
    setDragging(false);
  }

  const slideWidth = width > 0 ? width : undefined;
  const activeBarWidth = progressAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [0, 32],
  });

  // Tiny crisp settle on land (the real squish-and-stretch happens live during scrollX)
  const activePillScaleY = landBounce.interpolate({ inputRange: [0, 1, 2], outputRange: [0.96, 1.06, 1] });
  const activePillScaleX = landBounce.interpolate({ inputRange: [0, 1, 2], outputRange: [1.04, 0.96, 1] });
  const activeSvgScaleY = landBounce.interpolate({ inputRange: [0, 1, 2], outputRange: [0.97, 1.03, 1] });
  const activeSvgScaleX = landBounce.interpolate({ inputRange: [0, 1, 2], outputRange: [1.03, 0.98, 1] });

  const textParallax = (i: number) => {
    if (reduceMotion || width <= 0) return {};
    const c = i * width;
    return {
      opacity: scrollX.interpolate({
        inputRange: [c - width * 0.85, c, c + width * 0.85],
        outputRange: [0.2, 1, 0.2],
        extrapolate: "clamp",
      }),
      transform: [
        {
          translateX: scrollX.interpolate({
            inputRange: [c - width, c, c + width],
            outputRange: [-14, 0, 14],
            extrapolate: "clamp",
          }),
        },
      ],
    };
  };

  // Volume-preserving squash & stretch on the active SVG during scroll + elastic rebound on land
  const svgParallax = (i: number) => {
    if (reduceMotion || width <= 0) return {};
    const c = i * width;
    const isActive = i === index;
    return {
      opacity: scrollX.interpolate({
        inputRange: [c - width * 0.8, c, c + width * 0.8],
        outputRange: [0.18, 1, 0.18],
        extrapolate: "clamp",
      }),
      transform: [
        {
          translateX: scrollX.interpolate({
            inputRange: [c - width, c, c + width],
            outputRange: [26, 0, -26],
            extrapolate: "clamp",
          }),
        },
        {
          scaleX: scrollX.interpolate({
            inputRange: [c - width, c - width * 0.7, c - width * 0.22, c, c + width * 0.22, c + width * 0.7, c + width],
            outputRange: [1, 1.18, 1.18, 1, 1.18, 1.18, 1],
            extrapolate: "clamp",
          }),
        },
        {
          scaleY: scrollX.interpolate({
            inputRange: [c - width, c - width * 0.7, c - width * 0.22, c, c + width * 0.22, c + width * 0.7, c + width],
            outputRange: [1, 0.82, 0.82, 1, 0.82, 0.82, 1],
            extrapolate: "clamp",
          }),
        },
        ...(isActive ? [{ scaleX: activeSvgScaleX }, { scaleY: activeSvgScaleY }] : []),
      ],
    };
  };

  const slideBoxStyle = {
    width: slideWidth,
    height: cardHeight,
    flexDirection: "row" as const,
    alignItems: "center" as const,
    gap: compact ? 12 : 14,
    paddingHorizontal: compact ? 16 : 18,
    paddingVertical: compact ? 12 : spacious ? 16 : 14,
    overflow: "hidden" as const,
  };

  return (
    <View
      accessibilityRole="adjustable"
      accessibilityLabel="TradeSura highlights"
    >
      {/* Seamless full-bleed dark-glass card — zero box shadow */}
      <View
        className="overflow-hidden rounded-2xl border border-white/15 bg-[#0C1D35]"
        style={{ borderTopColor: "rgba(255,255,255,0.22)" }}
      >
        {/* Measure onLayout on the ScrollView itself (inside the 1px border) so
            each slide width matches the exact inner paging width with zero edge bleed. */}
        <Animated.ScrollView
          ref={scrollRef}
          horizontal
          pagingEnabled
          showsHorizontalScrollIndicator={false}
          decelerationRate="fast"
          scrollEventThrottle={16}
          onLayout={(e) => {
            const nextW = e.nativeEvent.layout.width;
            if (nextW > 0 && Math.abs(nextW - width) > 0.25) setWidth(nextW);
          }}
          onScroll={Animated.event([{ nativeEvent: { contentOffset: { x: scrollX } } }], {
            useNativeDriver: false,
          })}
          onScrollBeginDrag={() => setDragging(true)}
          onMomentumScrollEnd={onScrollEnd}
          onScrollEndDrag={onScrollEnd}
        >
          {/* Optional Slide 0 (tiny viewports): Letter / text code entry */}
          {hasCodeSlide && (
            <View
              style={{
                width: slideWidth,
                height: cardHeight,
                justifyContent: "center",
                paddingHorizontal: 16,
                paddingVertical: 10,
                overflow: "hidden",
              }}
            >
              <CardAmbientGlow id="code" primary="#5FA3F0" secondary="#3DD68C" />
              {codeSlide}
            </View>
          )}

          {/* Slide 1 (first card unless letterbox is embedded): No selling needed */}
          <View style={slideBoxStyle}>
            <CardAmbientGlow id="handover" primary="#5FA3F0" secondary="#3DD68C" />
            <Animated.View style={[{ flex: 1, flexShrink: 1, minWidth: 0, gap: 4 }, textParallax(offset)]}>
              <Text className="text-[13px] font-semibold leading-[17px] text-brand-blue-lift">
                No selling needed
              </Text>
              <Text className="text-[15.5px] font-bold leading-[20px] text-white">
                Hand over your phone.
              </Text>
              <Text className="text-[13px] leading-[17.5px] text-white/70">
                The app sells it · Keep 80%, Fridays
              </Text>
            </Animated.View>
            <Animated.View style={[{ width: svgSize, height: svgSize, flexShrink: 0, alignItems: "center", justifyContent: "center" }, svgParallax(offset)]}>
              <HandoverIllustration active={index === offset} reduceMotion={reduceMotion} size={svgSize} />
            </Animated.View>
          </View>

          {/* Slide 2: Earnings */}
          <View style={slideBoxStyle}>
            <CardAmbientGlow id="earn" primary="#3DD68C" secondary="#5FA3F0" />
            <Animated.View style={[{ flex: 1, flexShrink: 1, minWidth: 0, gap: 5 }, textParallax(offset + 1)]}>
              <Text className="text-[13px] font-semibold leading-[17px] text-white/70">
                What you could earn
              </Text>
              <Text className="text-[16px] font-bold leading-[24px] text-white">
                <Text className={`${compact ? "text-[20px]" : "text-[22px]"} font-extrabold text-copper`}>
                  {formatPounds(yearlyPence(EXAMPLE_CUSTOMERS))}
                </Text>{" "}
                a year
              </Text>
              <Text className="text-[13px] leading-[18px] text-white/70">
                Example: {EXAMPLE_CUSTOMERS} customers at £{EXAMPLE_PLAN_PENCE / 100}/mo
              </Text>
            </Animated.View>
            <Animated.View style={[{ width: svgSize, height: svgSize, flexShrink: 0, alignItems: "center", justifyContent: "center" }, svgParallax(offset + 1)]}>
              <EarningsIllustration active={index === offset + 1} reduceMotion={reduceMotion} size={svgSize} />
            </Animated.View>
          </View>

          {/* Slide 3: Import your book */}
          <View style={slideBoxStyle}>
            <CardAmbientGlow id="import" primary="#5FA3F0" secondary="#3DD68C" />
            <Animated.View style={[{ flex: 1, flexShrink: 1, minWidth: 0, gap: 5 }, textParallax(offset + 2)]}>
              <Text className="text-[13px] font-semibold leading-[17px] text-brand-blue-lift">
                Already got customers?
              </Text>
              <Text className="text-[16px] font-bold leading-[21px] text-white">
                Import &amp; offer in one tap.
              </Text>
              <Text className="text-[13px] leading-[18px] text-white/70">
                Contacts, CSV, or one at a time.
              </Text>
            </Animated.View>
            <Animated.View style={[{ width: svgSize, height: svgSize, flexShrink: 0, alignItems: "center", justifyContent: "center" }, svgParallax(offset + 2)]}>
              <ImportBookIllustration active={index === offset + 2} reduceMotion={reduceMotion} size={svgSize} />
            </Animated.View>
          </View>

          {/* Slide 4: Free · 80% · Fridays (consistent editorial typography) */}
          <View style={slideBoxStyle}>
            <CardAmbientGlow id="payout" primary="#3DD68C" secondary="#5FA3F0" />
            <Animated.View style={[{ flex: 1, flexShrink: 1, minWidth: 0, gap: 5 }, textParallax(offset + 3)]}>
              <Text className="text-[13px] font-semibold leading-[17px] text-white/70">
                Free to join
              </Text>
              <Text className="text-[16px] font-bold leading-[24px] text-white">
                Keep{" "}
                <Text className={`${compact ? "text-[20px]" : "text-[22px]"} font-extrabold text-copper`}>
                  80%
                </Text>
                , paid Fridays.
              </Text>
              <Text className="text-[13px] leading-[18px] text-white/70">
                No monthly fees · Direct to your bank
              </Text>
            </Animated.View>
            <Animated.View style={[{ width: svgSize, height: svgSize, flexShrink: 0, alignItems: "center", justifyContent: "center" }, svgParallax(offset + 3)]}>
              <PayoutRingIllustration active={index === offset + 3} reduceMotion={reduceMotion} size={svgSize} />
            </Animated.View>
          </View>
        </Animated.ScrollView>
      </View>

      {/* Morphing floating progress pills — only the active pill squashes & stretches */}
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "center",
          gap: 8,
          paddingTop: 10,
        }}
      >
        {Array.from({ length: slideCount }).map((_, i) => {
          const active = i === index;
          const dotWidth =
            width > 0
              ? scrollX.interpolate({
                  inputRange: [(i - 1) * width, i * width, (i + 1) * width],
                  outputRange: [6, 32, 6],
                  extrapolate: "clamp",
                })
              : active
                ? 32
                : 6;
          // Per-pill volume-preserving squash & stretch live from the first pixel of scrolling
          const c = i * width;
          const pillScrollY =
            !reduceMotion && width > 0
              ? scrollX.interpolate({
                  inputRange: [c - width, c - width * 0.7, c - width * 0.2, c, c + width * 0.2, c + width * 0.7, c + width],
                  outputRange: [1, 0.62, 0.62, 1, 0.62, 0.62, 1],
                  extrapolate: "clamp",
                })
              : 1;
          const pillScrollX =
            !reduceMotion && width > 0
              ? scrollX.interpolate({
                  inputRange: [c - width, c - width * 0.7, c - width * 0.2, c, c + width * 0.2, c + width * 0.7, c + width],
                  outputRange: [1, 1.32, 1.32, 1, 1.32, 1.32, 1],
                  extrapolate: "clamp",
                })
              : 1;
          const swipeGlowOpacity =
            width > 0
              ? scrollX.interpolate({
                  inputRange: [(i - 0.6) * width, i * width, (i + 0.6) * width],
                  outputRange: [0, 1, 0],
                  extrapolate: "clamp",
                })
              : active
                ? 1
                : 0;
          return (
            <Pressable
              key={i}
              onPress={() => goTo(i)}
              hitSlop={10}
              accessibilityRole="button"
              accessibilityLabel={`Slide ${i + 1} of ${slideCount}`}
              accessibilityState={{ selected: active }}
            >
              <Animated.View
                style={{
                  height: 4.5,
                  width: dotWidth,
                  borderRadius: 3,
                  backgroundColor: "rgba(255,255,255,0.24)",
                  overflow: "hidden",
                  transform: active && !reduceMotion
                    ? [{ scaleX: pillScrollX }, { scaleY: pillScrollY }, { scaleX: activePillScaleX }, { scaleY: activePillScaleY }]
                    : [{ scaleX: pillScrollX }, { scaleY: pillScrollY }],
                }}
              >
                {dragging ? (
                  <Animated.View
                    style={{
                      position: "absolute",
                      top: 0,
                      bottom: 0,
                      left: 0,
                      right: 0,
                      backgroundColor: "#5FA3F0",
                      opacity: swipeGlowOpacity,
                    }}
                  />
                ) : (
                  active && (
                    <Animated.View
                      style={{
                        height: 4.5,
                        width: activeBarWidth,
                        borderRadius: 3,
                        backgroundColor: "#5FA3F0",
                      }}
                    />
                  )
                )}
              </Animated.View>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}
