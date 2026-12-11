import { useEffect, useRef, useState } from "react";
import { View, Text, Pressable, Animated, Easing, PanResponder, Platform } from "react-native";
import * as Haptics from "expo-haptics";
import Svg, {
  Circle,
  ClipPath,
  Defs,
  G,
  Line,
  LinearGradient as SvgGradient,
  Path,
  RadialGradient,
  Rect,
  Stop,
  Text as SvgText,
} from "react-native-svg";

const AnimatedCircle = Animated.createAnimatedComponent(Circle);
const AnimatedG = Animated.createAnimatedComponent(G);
const AnimatedPath = Animated.createAnimatedComponent(Path);
const AnimatedRect = Animated.createAnimatedComponent(Rect);

/**
 * Full-bleed radial ambient light layer for dark-navy hero & focal cards.
 * Uses unique gradient IDs per instance so iOS react-native-svg defs never collide.
 */
export function AmbientCardGlow({
  id,
  primary = "#3DD68C",
  secondary = "#5FA3F0",
  intensity = 0.22,
}: {
  id: string;
  primary?: string;
  secondary?: string;
  intensity?: number;
}) {
  return (
    <View
      pointerEvents="none"
      style={{ position: "absolute", top: 0, right: 0, bottom: 0, left: 0, overflow: "hidden" }}
    >
      <Svg width="100%" height="100%" preserveAspectRatio="none" viewBox="0 0 360 140">
        <Defs>
          <RadialGradient id={`acgR-${id}`} cx="86%" cy="46%" r="58%">
            <Stop offset="0" stopColor={primary} stopOpacity={String(intensity)} />
            <Stop offset="0.48" stopColor={primary} stopOpacity={String(intensity * 0.35)} />
            <Stop offset="0.85" stopColor={primary} stopOpacity="0" />
          </RadialGradient>
          <RadialGradient id={`acgL-${id}`} cx="12%" cy="12%" r="52%">
            <Stop offset="0" stopColor={secondary} stopOpacity={String(intensity * 0.55)} />
            <Stop offset="0.72" stopColor={secondary} stopOpacity="0" />
          </RadialGradient>
        </Defs>
        <Rect x="0" y="0" width="360" height="140" fill={`url(#acgR-${id})`} />
        <Rect x="0" y="0" width="360" height="140" fill={`url(#acgL-${id})`} />
      </Svg>
    </View>
  );
}

/**
 * 100% native-driver animated SVG for Payouts before the first payout lands:
 * Rotating dashed orbital ring + glowing £ medallion + soft pulsing aura.
 */
export function PayoutsReadyIllustration({ size = 48 }: { size?: number }) {
  const orbit = useRef(new Animated.Value(0)).current;
  const pulse = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    const o = Animated.loop(
      Animated.timing(orbit, {
        toValue: 1,
        duration: 16000,
        easing: Easing.linear,
        useNativeDriver: true,
      }),
    );
    const p = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { toValue: 1, duration: 2000, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
        Animated.timing(pulse, { toValue: 0, duration: 0, useNativeDriver: true }),
      ]),
    );
    o.start();
    p.start();
    return () => {
      o.stop();
      p.stop();
    };
  }, [orbit, pulse]);

  const rot = orbit.interpolate({ inputRange: [0, 1], outputRange: ["0deg", "360deg"] });
  const auraScale = pulse.interpolate({ inputRange: [0, 1], outputRange: [0.65, 1.15] });
  const auraOp = pulse.interpolate({ inputRange: [0, 0.25, 1], outputRange: [0, 0.42, 0] });

  return (
    <View style={{ width: size, height: size, alignItems: "center", justifyContent: "center" }}>
      <Animated.View
        pointerEvents="none"
        style={{
          position: "absolute",
          width: size,
          height: size,
          borderRadius: size / 2,
          borderWidth: 1.4,
          borderColor: "#3DD68C",
          opacity: auraOp,
          transform: [{ scale: auraScale }],
        }}
      />
      <Animated.View
        pointerEvents="none"
        style={{ position: "absolute", width: size, height: size, transform: [{ rotateZ: rot }] }}
      >
        <Svg width={size} height={size} viewBox="0 0 56 56">
          <Defs>
            <SvgGradient id="payReadyArc" x1="0" y1="0" x2="1" y2="1">
              <Stop offset="0" stopColor="#3DD68C" />
              <Stop offset="1" stopColor="#5FA3F0" />
            </SvgGradient>
          </Defs>
          <Circle
            cx="28"
            cy="28"
            r="23"
            fill="none"
            stroke="url(#payReadyArc)"
            strokeWidth="1.3"
            strokeDasharray="3.5 5.5"
            opacity={0.75}
          />
        </Svg>
      </Animated.View>
      <Svg width={size} height={size} viewBox="0 0 56 56">
        <Defs>
          <SvgGradient id="payReadyCore" x1="0" y1="0" x2="1" y2="1">
            <Stop offset="0" stopColor="#3DD68C" />
            <Stop offset="1" stopColor="#5FA3F0" />
          </SvgGradient>
        </Defs>
        <Circle cx="28" cy="28" r="16.5" fill="#0B1A2E" stroke="url(#payReadyCore)" strokeWidth="2" />
        <SvgText
          x="28"
          y="33.5"
          textAnchor="middle"
          fill="#3DD68C"
          fontSize="16"
          fontWeight="800"
          fontFamily="system-ui, -apple-system, sans-serif"
        >
          £
        </SvgText>
      </Svg>
    </View>
  );
}

/**
 * 100% native-driver animated SVG for Reminders empty state:
 * Crisp calendar card floating softly + auto-reminder bell with radar pulse.
 */
export function RemindersEmptyIllustration({ size = 62 }: { size?: number }) {
  const floatAnim = useRef(new Animated.Value(0)).current;
  const ringAnim = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    const bob = Animated.loop(
      Animated.sequence([
        Animated.timing(floatAnim, { toValue: 1, duration: 2200, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
        Animated.timing(floatAnim, { toValue: 0, duration: 2200, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
      ]),
    );
    const wave = Animated.loop(
      Animated.sequence([
        Animated.timing(ringAnim, { toValue: 1, duration: 2000, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
        Animated.timing(ringAnim, { toValue: 0, duration: 0, useNativeDriver: true }),
      ]),
    );
    bob.start();
    wave.start();
    return () => {
      bob.stop();
      wave.stop();
    };
  }, [floatAnim, ringAnim]);

  const y = floatAnim.interpolate({ inputRange: [0, 1], outputRange: [1, -2.5] });
  const radarScale = ringAnim.interpolate({ inputRange: [0, 1], outputRange: [0.7, 1.8] });
  const op = ringAnim.interpolate({ inputRange: [0, 0.25, 1], outputRange: [0, 0.48, 0] });
  const badgeSize = size * (19 / 68);

  return (
    <View style={{ width: size, height: size }}>
      <Animated.View style={{ position: "absolute", width: size, height: size, transform: [{ translateY: y }] }}>
        <Svg width={size} height={size} viewBox="0 0 68 68">
          <Defs>
            <SvgGradient id="remCalBg" x1="0" y1="0" x2="1" y2="1">
              <Stop offset="0" stopColor="#1B3963" />
              <Stop offset="1" stopColor="#0E223D" />
            </SvgGradient>
          </Defs>
          <Rect x="10" y="16" width="40" height="40" rx="9" fill="url(#remCalBg)" stroke="rgba(122,184,255,0.55)" strokeWidth="1.4" />
          <Line x1="10" y1="27" x2="50" y2="27" stroke="rgba(122,184,255,0.35)" strokeWidth="1.2" />
          <Line x1="21" y1="12" x2="21" y2="20" stroke="#5FA3F0" strokeWidth="2.2" strokeLinecap="round" />
          <Line x1="39" y1="12" x2="39" y2="20" stroke="#5FA3F0" strokeWidth="2.2" strokeLinecap="round" />
          <Circle cx="20" cy="36" r="2.2" fill="rgba(255,255,255,0.35)" />
          <Circle cx="30" cy="36" r="2.2" fill="#3DD68C" />
          <Circle cx="40" cy="36" r="2.2" fill="rgba(255,255,255,0.35)" />
          <Circle cx="20" cy="46" r="2.2" fill="rgba(255,255,255,0.22)" />
          <Circle cx="30" cy="46" r="2.2" fill="rgba(255,255,255,0.22)" />
          <Circle cx="40" cy="46" r="2.2" fill="#5FA3F0" />
        </Svg>
      </Animated.View>

      {/* Native-driver radar pulse behind bell badge */}
      <Animated.View
        pointerEvents="none"
        style={{
          position: "absolute",
          left: size * (50 / 68) - badgeSize / 2,
          top: size * (20 / 68) - badgeSize / 2,
          width: badgeSize,
          height: badgeSize,
          borderRadius: badgeSize / 2,
          borderWidth: 1.4,
          borderColor: "#5FA3F0",
          opacity: op,
          transform: [{ scale: radarScale }],
        }}
      />
      <Svg width={size} height={size} viewBox="0 0 68 68" style={{ position: "absolute" }}>
        <Circle cx="50" cy="20" r="9.5" fill="#5FA3F0" stroke="#0C1D35" strokeWidth="2" />
        <Path
          d="M46.8 21.5 V18.8 C46.8 17 48.2 15.6 50 15.6 C51.8 15.6 53.2 17 53.2 18.8 V21.5 L54.2 22.5 H45.8 Z"
          fill="#0B1A2E"
        />
        <Circle cx="50" cy="24" r="1.1" fill="#0B1A2E" />
      </Svg>
    </View>
  );
}

/**
 * 100% native-driver OP-1 animated Member Pack SVG for Onboarding & Member Pack:
 * Minimalist wireframe box with a floating QR boiler sticker rising smoothly.
 */
export function MemberPackIllustration({ size = 44 }: { size?: number }) {
  const floatAnim = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    const bob = Animated.loop(
      Animated.sequence([
        Animated.timing(floatAnim, { toValue: 1, duration: 2200, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
        Animated.timing(floatAnim, { toValue: 0, duration: 2200, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
      ]),
    );
    bob.start();
    return () => bob.stop();
  }, [floatAnim]);

  const cardY = floatAnim.interpolate({ inputRange: [0, 1], outputRange: [1.5, -2.5] });

  return (
    <View style={{ width: size, height: size }}>
      <Animated.View style={{ position: "absolute", width: size, height: size, transform: [{ translateY: cardY }] }}>
        <Svg width={size} height={size} viewBox="0 0 48 48">
          <Rect x="14" y="8" width="20" height="18" rx="3" fill="#0E223D" stroke="#5FA3F0" strokeWidth="1.35" />
          <Rect x="18" y="12" width="5" height="5" rx="1" fill="#3DD68C" />
          <Line x1="25.5" y1="13.5" x2="30.5" y2="13.5" stroke="#FFFFFF" strokeWidth="1.3" strokeLinecap="round" />
          <Line x1="25.5" y1="16.5" x2="29.5" y2="16.5" stroke="rgba(255,255,255,0.55)" strokeWidth="1.2" strokeLinecap="round" />
        </Svg>
      </Animated.View>
      <Svg width={size} height={size} viewBox="0 0 48 48" style={{ position: "absolute" }}>
        <Path
          d="M8 22 L24 29 L40 22 V37 C40 38.5 38.8 39.5 37.5 39.5 H10.5 C9.2 39.5 8 38.5 8 37 Z"
          fill="#0E223D"
          stroke="#FFFFFF"
          strokeWidth="1.4"
          strokeLinejoin="round"
        />
        <Line x1="24" y1="29" x2="24" y2="39.5" stroke="rgba(255,255,255,0.35)" strokeWidth="1.1" />
      </Svg>
    </View>
  );
}

/**
 * Custom straight precision step progress bar (Sign-Up & Build Your Plan).
 * 100% native-driver GPU-animated: no JS-thread frame listeners, no curving.
 * When progressing up a step, a luminous shimmer wave sweeps down the gradient
 * bar and a crisp emerald shockwave ring bursts from the leading beacon dot.
 */
export function AnimatedStepBar({ step, total }: { step: number; total: number }) {
  const [barW, setBarW] = useState(0);
  const ratio = Math.max(0, Math.min(1, step / Math.max(1, total)));
  const prevStep = useRef(step);

  const fillScale = useRef(new Animated.Value(ratio)).current;
  const sheenX = useRef(new Animated.Value(0)).current;
  const sheenOp = useRef(new Animated.Value(0)).current;
  const burst = useRef(new Animated.Value(0)).current;
  const idlePulse = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    const advanced = step > prevStep.current;
    prevStep.current = step;

    Animated.spring(fillScale, {
      toValue: ratio,
      friction: 8,
      tension: 85,
      useNativeDriver: true,
    }).start();

    if (advanced || step >= 1) {
      sheenX.setValue(0);
      sheenOp.setValue(1);
      burst.setValue(0);
      Animated.parallel([
        Animated.timing(sheenX, {
          toValue: 1,
          duration: 560,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: true,
        }),
        Animated.sequence([
          Animated.delay(340),
          Animated.timing(sheenOp, { toValue: 0, duration: 220, useNativeDriver: true }),
        ]),
        Animated.timing(burst, {
          toValue: 1,
          duration: 620,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: true,
        }),
      ]).start();
    }
  }, [step, ratio, fillScale, sheenX, sheenOp, burst]);

  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(idlePulse, { toValue: 1, duration: 1500, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
        Animated.timing(idlePulse, { toValue: 0, duration: 1500, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [idlePulse]);

  const w = Math.max(1, barW);
  // Translate a full-width gradient fill from -w → 0 so scale/clip stays 100% native-driver
  const fillTranslateX = fillScale.interpolate({ inputRange: [0, 1], outputRange: [-w, 0] });
  const beaconX = fillScale.interpolate({ inputRange: [0, 1], outputRange: [4, Math.max(4, w - 4)] });
  const sheenTranslateX = sheenX.interpolate({ inputRange: [0, 1], outputRange: [-48, w] });
  const burstScale = burst.interpolate({ inputRange: [0, 1], outputRange: [0.8, 2.5] });
  const burstOp = burst.interpolate({ inputRange: [0, 0.2, 1], outputRange: [0, 0.65, 0] });
  const idleHaloScale = idlePulse.interpolate({ inputRange: [0, 1], outputRange: [1, 1.55] });
  const idleHaloOp = idlePulse.interpolate({ inputRange: [0, 1], outputRange: [0.38, 0.1] });

  return (
    <View
      onLayout={(e) => setBarW(e.nativeEvent.layout.width)}
      style={{ height: 22, justifyContent: "center" }}
    >
      {barW > 0 && (
        <View style={{ height: 22, justifyContent: "center" }}>
          {/* Straight recessed track */}
          <View
            style={{
              height: 6,
              borderRadius: 3,
              backgroundColor: "rgba(255,255,255,0.11)",
              overflow: "hidden",
            }}
          >
            {/* Native-driver sliding blue-to-emerald gradient fill */}
            <Animated.View
              style={{
                width: w,
                height: 6,
                borderRadius: 3,
                overflow: "hidden",
                transform: [{ translateX: fillTranslateX }],
              }}
            >
              <Svg width={w} height={6}>
                <Defs>
                  <SvgGradient id="stepBarGrad" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2={String(w)} y2="0">
                    <Stop offset="0" stopColor="#5FA3F0" />
                    <Stop offset="0.55" stopColor="#4BC0BE" />
                    <Stop offset="1" stopColor="#3DD68C" />
                  </SvgGradient>
                </Defs>
                <Rect x={0} y={0} width={w} height={6} rx={3} fill="url(#stepBarGrad)" />
              </Svg>
              {/* Luminous progress sweep beam */}
              <Animated.View
                pointerEvents="none"
                style={{
                  position: "absolute",
                  top: 0,
                  left: 0,
                  width: 48,
                  height: 6,
                  opacity: sheenOp,
                  transform: [{ translateX: sheenTranslateX }],
                }}
              >
                <Svg width={48} height={6}>
                  <Defs>
                    <SvgGradient id="stepSweep" x1="0" y1="0" x2="1" y2="0">
                      <Stop offset="0" stopColor="#FFFFFF" stopOpacity="0" />
                      <Stop offset="0.5" stopColor="#FFFFFF" stopOpacity="0.85" />
                      <Stop offset="1" stopColor="#FFFFFF" stopOpacity="0" />
                    </SvgGradient>
                  </Defs>
                  <Rect x={0} y={0} width={48} height={6} fill="url(#stepSweep)" />
                </Svg>
              </Animated.View>
            </Animated.View>
          </View>

          {/* Subtle step milestone ticks */}
          {Array.from({ length: total }, (_, idx) => {
            const nx = Math.min(w - 4, Math.max(4, w * ((idx + 1) / total)));
            if (idx + 1 === step) return null;
            const reached = idx + 1 < step;
            return (
              <View
                key={idx}
                pointerEvents="none"
                style={{
                  position: "absolute",
                  left: nx - 2.5,
                  width: 5,
                  height: 5,
                  borderRadius: 2.5,
                  backgroundColor: reached ? "#3DD68C" : "rgba(255,255,255,0.22)",
                }}
              />
            );
          })}

          {/* Leading-edge glowing beacon dot + shockwave burst */}
          <Animated.View
            pointerEvents="none"
            style={{
              position: "absolute",
              left: -6,
              width: 12,
              height: 12,
              alignItems: "center",
              justifyContent: "center",
              transform: [{ translateX: beaconX }],
            }}
          >
            <Animated.View
              style={{
                position: "absolute",
                width: 12,
                height: 12,
                borderRadius: 6,
                borderWidth: 1.5,
                borderColor: "#3DD68C",
                opacity: burstOp,
                transform: [{ scale: burstScale }],
              }}
            />
            <Animated.View
              style={{
                position: "absolute",
                width: 12,
                height: 12,
                borderRadius: 6,
                backgroundColor: "#3DD68C",
                opacity: idleHaloOp,
                transform: [{ scale: idleHaloScale }],
              }}
            />
            <View
              style={{
                width: 10,
                height: 10,
                borderRadius: 5,
                backgroundColor: "#FFFFFF",
                borderWidth: 2,
                borderColor: "#3DD68C",
              }}
            />
          </Animated.View>
        </View>
      )}
    </View>
  );
}

/**
 * Custom straight precision Earnings Slider (100% native-driver GPU-animated):
 * - Dead-straight recessed track with blue-to-emerald gradient fill (zero curving).
 * - Kinetic light-pulse sweep & emerald shockwave ring burst from the thumb when
 *   progressing upward.
 * - Custom TradeSura instrument dial thumb that smoothly rotates/ticks as you scrub,
 *   plus floating live counter pill and quick-tap milestone chips.
 * - Directional PanResponder so vertical ScrollView scrolling stays locked at 60/120fps.
 */
const DEFAULT_MILESTONES = [25, 50, 100, 150, 200];
const DEFAULT_PRESETS = [10, 20, 50, 100];

export function InteractiveEarningsSlider({
  value,
  min,
  max,
  onChange,
  onDragChange,
  presets = DEFAULT_PRESETS,
  milestones = DEFAULT_MILESTONES,
  accessibilityLabel = "Number of customers",
}: {
  value: number;
  min: number;
  max: number;
  onChange: (v: number) => void;
  onDragChange?: (dragging: boolean) => void;
  presets?: number[];
  milestones?: number[];
  accessibilityLabel?: string;
}) {
  const trackRef = useRef<View>(null);
  const trackMeasure = useRef({ x: 0, w: 1 });
  const [track, setTrack] = useState({ x: 0, w: 1 });
  const [dragging, setDragging] = useState(false);
  const prevVal = useRef(value);
  const lastHapticBucket = useRef(Math.floor(value / Math.max(1, Math.round((max - min) / 40))));
  const latest = useRef({ value, min, max, onChange, onDragChange });
  latest.current = { value, min, max, onChange, onDragChange };

  function setDrag(next: boolean) {
    setDragging(next);
    latest.current.onDragChange?.(next);
  }

  const f = Math.max(0, Math.min(1, (value - min) / (max - min)));
  const animF = useRef(new Animated.Value(f)).current;
  const thumbScale = useRef(new Animated.Value(1)).current;
  const tooltipAnim = useRef(new Animated.Value(0)).current;
  const haloAnim = useRef(new Animated.Value(0)).current;
  const burstAnim = useRef(new Animated.Value(0)).current;
  const sweepAnim = useRef(new Animated.Value(0)).current;
  const sweepOp = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    const wentUp = value > prevVal.current;
    prevVal.current = value;

    if (dragging) {
      animF.setValue(f);
    } else {
      Animated.spring(animF, {
        toValue: f,
        friction: 8,
        tension: 110,
        useNativeDriver: true,
      }).start();
    }

    // Trigger kinetic emerald ripple + bar energy sweep whenever value progresses up
    if (wentUp) {
      burstAnim.setValue(0);
      Animated.timing(burstAnim, {
        toValue: 1,
        duration: 480,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }).start();

      if (!dragging) {
        sweepAnim.setValue(0);
        sweepOp.setValue(0.95);
        Animated.parallel([
          Animated.timing(sweepAnim, {
            toValue: 1,
            duration: 520,
            easing: Easing.out(Easing.cubic),
            useNativeDriver: true,
          }),
          Animated.sequence([
            Animated.delay(280),
            Animated.timing(sweepOp, { toValue: 0, duration: 240, useNativeDriver: true }),
          ]),
        ]).start();
      }
    }
  }, [f, value, dragging, animF, burstAnim, sweepAnim, sweepOp]);

  useEffect(() => {
    Animated.parallel([
      Animated.spring(thumbScale, {
        toValue: dragging ? 1.15 : 1,
        friction: 6.5,
        tension: 180,
        useNativeDriver: true,
      }),
      Animated.spring(tooltipAnim, {
        toValue: dragging ? 1 : 0,
        friction: 7,
        tension: 150,
        useNativeDriver: true,
      }),
    ]).start();
  }, [dragging, thumbScale, tooltipAnim]);

  useEffect(() => {
    const h = Animated.loop(
      Animated.sequence([
        Animated.timing(haloAnim, { toValue: 1, duration: 1900, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
        Animated.timing(haloAnim, { toValue: 0, duration: 1900, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
      ]),
    );
    h.start();
    return () => h.stop();
  }, [haloAnim]);

  function measure() {
    trackRef.current?.measureInWindow((x, _y, w) => {
      if (w > 1) {
        trackMeasure.current = { x, w };
        setTrack({ x, w });
      }
    });
  }

  function triggerTick(nextVal: number) {
    const bucket = Math.floor(nextVal / 5);
    if (bucket !== lastHapticBucket.current) {
      lastHapticBucket.current = bucket;
      if (Platform.OS !== "web") {
        Haptics.selectionAsync().catch(() => {});
      }
    }
  }

  function fromPageX(pageX: number) {
    const { x, w } = trackMeasure.current;
    const { value: cur, min: lo, max: hi, onChange: emit } = latest.current;
    const ratio = Math.max(0, Math.min(1, (pageX - x) / Math.max(1, w)));
    const v = Math.round(lo + ratio * (hi - lo));
    if (v !== cur) {
      triggerTick(v);
      emit(v);
    }
  }

  // Directional PanResponder: vertical scroll glides smoothly; horizontal drag locks slider
  const panResponder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => false,
      onMoveShouldSetPanResponder: (_e, g) => Math.abs(g.dx) > Math.abs(g.dy) * 1.15 && Math.abs(g.dx) > 4,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: (e) => {
        setDrag(true);
        measure();
        fromPageX(e.nativeEvent.pageX);
      },
      onPanResponderMove: (e) => fromPageX(e.nativeEvent.pageX),
      onPanResponderRelease: () => setDrag(false),
      onPanResponderTerminate: () => setDrag(false),
    }),
  ).current;

  const THUMB = 32;
  const w = Math.max(1, track.w);
  const fillTranslateX = animF.interpolate({ inputRange: [0, 1], outputRange: [-w, 0] });
  const thumbX = animF.interpolate({ inputRange: [0, 1], outputRange: [0, w] });
  const dialRot = animF.interpolate({ inputRange: [0, 1], outputRange: ["0deg", "270deg"] });
  const sweepTranslateX = sweepAnim.interpolate({ inputRange: [0, 1], outputRange: [-54, w] });
  const haloScale = haloAnim.interpolate({ inputRange: [0, 1], outputRange: [1, 1.42] });
  const haloOp = haloAnim.interpolate({ inputRange: [0, 1], outputRange: [0.32, 0.05] });
  const burstScale = burstAnim.interpolate({ inputRange: [0, 1], outputRange: [0.95, 1.95] });
  const burstOp = burstAnim.interpolate({ inputRange: [0, 0.2, 1], outputRange: [0, 0.58, 0] });
  const tooltipY = tooltipAnim.interpolate({ inputRange: [0, 1], outputRange: [6, 0] });

  return (
    <View style={{ paddingHorizontal: 14 }}>
      <Pressable
        ref={trackRef}
        onLayout={(e) => {
          const nw = e.nativeEvent.layout.width;
          if (nw > 1) {
            trackMeasure.current = { ...trackMeasure.current, w: nw };
            setTrack((prev) => ({ ...prev, w: nw }));
          }
          measure();
        }}
        onPress={(e) => {
          measure();
          fromPageX(e.nativeEvent.pageX);
        }}
        {...panResponder.panHandlers}
        style={{ height: 56, justifyContent: "center" }}
        accessible
        accessibilityRole="adjustable"
        accessibilityLabel={accessibilityLabel}
        accessibilityValue={{ min, max, now: value, text: `${value} customers` }}
        accessibilityActions={[{ name: "increment" }, { name: "decrement" }]}
        onAccessibilityAction={(e) => {
          const step = e.nativeEvent.actionName === "increment" ? 1 : -1;
          onChange(Math.max(min, Math.min(max, value + step)));
        }}
      >
        {/* Straight recessed bar with native-driver blue-to-emerald fill + kinetic sweep */}
        {track.w > 1 && (
          <View>
            <View
              style={{
                height: 8,
                borderRadius: 4,
                backgroundColor: "rgba(255,255,255,0.10)",
                borderWidth: 1,
                borderColor: "rgba(255,255,255,0.08)",
                overflow: "hidden",
              }}
            >
              <Animated.View
                style={{
                  width: w,
                  height: 8,
                  borderRadius: 4,
                  overflow: "hidden",
                  transform: [{ translateX: fillTranslateX }],
                }}
              >
                <Svg width={w} height={8}>
                  <Defs>
                    <SvgGradient id="earnTrackGrad" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2={String(w)} y2="0">
                      <Stop offset="0" stopColor="#5FA3F0" />
                      <Stop offset="0.55" stopColor="#4BC0BE" />
                      <Stop offset="1" stopColor="#3DD68C" />
                    </SvgGradient>
                  </Defs>
                  <Rect x={0} y={0} width={w} height={8} rx={4} fill="url(#earnTrackGrad)" />
                </Svg>
                <Animated.View
                  pointerEvents="none"
                  style={{
                    position: "absolute",
                    top: 0,
                    left: 0,
                    width: 54,
                    height: 8,
                    opacity: sweepOp,
                    transform: [{ translateX: sweepTranslateX }],
                  }}
                >
                  <Svg width={54} height={8}>
                    <Defs>
                      <SvgGradient id="earnSweep" x1="0" y1="0" x2="1" y2="0">
                        <Stop offset="0" stopColor="#FFFFFF" stopOpacity="0" />
                        <Stop offset="0.5" stopColor="#FFFFFF" stopOpacity="0.85" />
                        <Stop offset="1" stopColor="#FFFFFF" stopOpacity="0" />
                      </SvgGradient>
                    </Defs>
                    <Rect x={0} y={0} width={54} height={8} fill="url(#earnSweep)" />
                  </Svg>
                </Animated.View>
              </Animated.View>
            </View>

            {/* Precision caliper milestone ticks underneath */}
            <View style={{ height: 10, marginTop: 4 }}>
              {milestones.map((m) => {
                const mx = ((m - min) / (max - min)) * w;
                const passed = value >= m;
                return (
                  <View
                    key={m}
                    pointerEvents="none"
                    style={{
                      position: "absolute",
                      left: mx - 1,
                      top: 0,
                      width: passed ? 2 : 1.5,
                      height: passed ? 7 : 4,
                      borderRadius: 1,
                      backgroundColor: passed ? "#3DD68C" : "rgba(255,255,255,0.22)",
                    }}
                  />
                );
              })}
            </View>
          </View>
        )}

        {/* Floating live counter pill while dragging */}
        <Animated.View
          pointerEvents="none"
          style={{
            position: "absolute",
            top: -16,
            left: -22,
            width: 44,
            alignItems: "center",
            opacity: tooltipAnim,
            transform: [{ translateX: thumbX }, { translateY: tooltipY }],
          }}
        >
          <View
            style={{
              backgroundColor: "#3DD68C",
              paddingHorizontal: 8,
              paddingVertical: 2,
              borderRadius: 999,
            }}
          >
            <Text style={{ fontSize: 13, fontWeight: "800", color: "#0B1A2E" }}>{value}</Text>
          </View>
        </Animated.View>

        {/* Custom TradeSura Instrument Dial Thumb + emerald shockwave burst (100% native-driver) */}
        <Animated.View
          pointerEvents="none"
          style={{
            position: "absolute",
            top: 5,
            left: -THUMB / 2,
            width: THUMB,
            height: THUMB,
            alignItems: "center",
            justifyContent: "center",
            transform: [{ translateX: thumbX }],
          }}
        >
          {/* Radial emerald shockwave ring on upward progress */}
          <Animated.View
            style={{
              position: "absolute",
              width: THUMB,
              height: THUMB,
              borderRadius: THUMB / 2,
              borderWidth: 2,
              borderColor: "#3DD68C",
              opacity: burstOp,
              transform: [{ scale: burstScale }],
            }}
          />
          {/* Breathing emerald ambient halo */}
          <Animated.View
            style={{
              position: "absolute",
              width: THUMB,
              height: THUMB,
              borderRadius: THUMB / 2,
              backgroundColor: "#3DD68C",
              opacity: haloOp,
              transform: [{ scale: haloScale }],
            }}
          />
          {/* Tactile instrument dial circle with rotating two-tone TradeSura arc */}
          <Animated.View
            style={{
              width: THUMB,
              height: THUMB,
              borderRadius: THUMB / 2,
              backgroundColor: "#0B1A2E",
              borderWidth: 2.5,
              borderColor: "#FFFFFF",
              alignItems: "center",
              justifyContent: "center",
              transform: [{ scale: thumbScale }, { rotateZ: dialRot }],
            }}
          >
            <Svg width={20} height={20} viewBox="0 0 20 20">
              <Circle cx="10" cy="10" r="6.5" fill="none" stroke="#5FA3F0" strokeWidth="2.4" strokeOpacity={0.35} />
              <Path
                d="M10 3.5 A6.5 6.5 0 0 1 16.5 10"
                fill="none"
                stroke="#3DD68C"
                strokeWidth="2.6"
                strokeLinecap="round"
              />
              <Circle cx="10" cy="10" r="2.2" fill={dragging ? "#3DD68C" : "#FFFFFF"} />
            </Svg>
          </Animated.View>
        </Animated.View>
      </Pressable>

      {/* Quick-tap milestone chips with tactile press spring */}
      <View style={{ flexDirection: "row", justifyContent: "center", gap: 8, marginTop: 2, marginBottom: 8 }}>
        {presets.map((p) => {
          const active = value === p;
          return (
            <Pressable
              key={p}
              onPress={() => {
                if (Platform.OS !== "web") Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
                onChange(p);
              }}
              style={({ pressed }) => ({
                paddingHorizontal: 12,
                paddingVertical: 4,
                borderRadius: 999,
                borderWidth: 1,
                borderColor: active ? "rgba(61,214,140,0.7)" : "rgba(255,255,255,0.14)",
                backgroundColor: active ? "rgba(61,214,140,0.15)" : "rgba(255,255,255,0.04)",
                transform: [{ scale: pressed ? 0.92 : 1 }],
              })}
              accessibilityRole="button"
              accessibilityLabel={`Set to ${p} customers`}
            >
              <Text
                style={{
                  fontSize: 13,
                  fontWeight: active ? "700" : "500",
                  color: active ? "#3DD68C" : "rgba(255,255,255,0.72)",
                }}
              >
                {p}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

/**
 * Handcrafted OP-1 inspired two-tone mini-SVGs for the Onboarding Grow rows.
 * Renders identically on iOS, Android, and Web (no missing web glyph boxes).
 */
export function GrowStepSvg({ stepKey, size = 20 }: { stepKey: string; size?: number }) {
  switch (stepKey) {
    case "profile":
      return (
        <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
          <Circle cx="11" cy="11" r="6.5" stroke="#5FA3F0" strokeWidth="1.8" />
          <Line x1="16" y1="16" x2="20.5" y2="20.5" stroke="#3DD68C" strokeWidth="2" strokeLinecap="round" />
          <Circle cx="11" cy="11" r="2" fill="#3DD68C" opacity={0.8} />
        </Svg>
      );
    case "website":
      return (
        <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
          <Path d="M8.5 8 L4 12 L8.5 16" stroke="#5FA3F0" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
          <Path d="M15.5 8 L20 12 L15.5 16" stroke="#5FA3F0" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
          <Line x1="13.5" y1="6.5" x2="10.5" y2="17.5" stroke="#3DD68C" strokeWidth="1.8" strokeLinecap="round" />
        </Svg>
      );
    case "customers":
    case "firstTen":
      return (
        <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
          <Circle cx="9.5" cy="8.5" r="3.2" stroke="#5FA3F0" strokeWidth="1.7" />
          <Path d="M3.5 19 C3.5 15.8 6.2 13.8 9.5 13.8 C12.8 13.8 15.5 15.8 15.5 19" stroke="#5FA3F0" strokeWidth="1.7" strokeLinecap="round" />
          <Circle cx="16.8" cy="9.5" r="2.3" stroke="#3DD68C" strokeWidth="1.6" />
          <Path d="M16.5 14.3 C18.8 14.6 20.5 16.3 20.5 18.8" stroke="#3DD68C" strokeWidth="1.6" strokeLinecap="round" />
        </Svg>
      );
    case "goal":
      return (
        <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
          <Circle cx="12" cy="12" r="8" stroke="#5FA3F0" strokeWidth="1.6" strokeOpacity="0.65" />
          <Circle cx="12" cy="12" r="4.5" stroke="#5FA3F0" strokeWidth="1.6" />
          <Circle cx="12" cy="12" r="2" fill="#3DD68C" />
        </Svg>
      );
    case "video":
      return (
        <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
          <Rect x="3.5" y="5.5" width="17" height="13" rx="3.5" stroke="#5FA3F0" strokeWidth="1.7" />
          <Path d="M10.2 9.2 L15.4 12 L10.2 14.8 Z" fill="#3DD68C" />
        </Svg>
      );
    case "commission":
      return (
        <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
          <Circle cx="12" cy="12" r="8" stroke="#5FA3F0" strokeWidth="1.7" />
          <SvgText
            x="12"
            y="16"
            textAnchor="middle"
            fill="#3DD68C"
            fontSize="12"
            fontWeight="800"
            fontFamily="system-ui, -apple-system, sans-serif"
          >
            £
          </SvgText>
        </Svg>
      );
    case "invite":
    default:
      return (
        <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
          <Circle cx="17.5" cy="6.5" r="2.5" stroke="#3DD68C" strokeWidth="1.7" />
          <Circle cx="6.5" cy="12" r="2.5" stroke="#5FA3F0" strokeWidth="1.7" />
          <Circle cx="17.5" cy="17.5" r="2.5" stroke="#3DD68C" strokeWidth="1.7" />
          <Line x1="8.8" y1="10.8" x2="15.2" y2="7.7" stroke="#5FA3F0" strokeWidth="1.6" />
          <Line x1="8.8" y1="13.2" x2="15.2" y2="16.3" stroke="#5FA3F0" strokeWidth="1.6" />
        </Svg>
      );
  }
}

/**
 * 100% native-driver animated top-right corner SVG for "Your plan page / Add your photo or logo" card:
 * OP-1 viewfinder with gently floating badge & breathing focus dot.
 */
export function BrandLogoCardSvg({ size = 48 }: { size?: number }) {
  const floatAnim = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(floatAnim, { toValue: 1, duration: 2300, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
        Animated.timing(floatAnim, { toValue: 0, duration: 2300, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [floatAnim]);

  const y = floatAnim.interpolate({ inputRange: [0, 1], outputRange: [1, -2] });

  return (
    <View style={{ width: size, height: size }}>
      <Svg width={size} height={size} viewBox="0 0 52 52" fill="none" style={{ position: "absolute" }}>
        <Path d="M8 17 V11 C8 9.3 9.3 8 11 8 H17" stroke="#5FA3F0" strokeWidth="1.7" strokeLinecap="round" />
        <Path d="M35 8 H41 C42.7 8 44 9.3 44 11 V17" stroke="#5FA3F0" strokeWidth="1.7" strokeLinecap="round" />
        <Path d="M44 35 V41 C44 42.7 42.7 44 41 44 H35" stroke="#5FA3F0" strokeWidth="1.7" strokeLinecap="round" />
        <Path d="M17 44 H11 C9.3 44 8 42.7 8 41 V35" stroke="#5FA3F0" strokeWidth="1.7" strokeLinecap="round" />
      </Svg>
      <Animated.View style={{ position: "absolute", width: size, height: size, transform: [{ translateY: y }] }}>
        <Svg width={size} height={size} viewBox="0 0 52 52" fill="none">
          <Circle cx="26" cy="23" r="6" stroke="#FFFFFF" strokeWidth="1.5" />
          <Path d="M16.5 36.5 C17.5 31.8 21.3 29.5 26 29.5 C30.7 29.5 34.5 31.8 35.5 36.5" stroke="#FFFFFF" strokeWidth="1.5" strokeLinecap="round" />
          <Circle cx="36" cy="16" r="2.8" fill="#3DD68C" />
        </Svg>
      </Animated.View>
    </View>
  );
}

/**
 * 100% native-driver animated top-right corner SVG for "Keep growing" card on Home:
 * Ascending bars with a softly rising emerald progress spark.
 */
export function GrowthStepsCardSvg({ size = 48 }: { size?: number }) {
  const pulse = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { toValue: 1, duration: 2000, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
        Animated.timing(pulse, { toValue: 0, duration: 2000, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [pulse]);

  const sparkY = pulse.interpolate({ inputRange: [0, 1], outputRange: [1.5, -2.5] });

  return (
    <View style={{ width: size, height: size }}>
      <Svg width={size} height={size} viewBox="0 0 52 52" fill="none" style={{ position: "absolute" }}>
        <Line x1="8" y1="42" x2="44" y2="42" stroke="rgba(255,255,255,0.18)" strokeWidth="1.3" strokeLinecap="round" />
        <Rect x="11" y="30" width="6" height="12" rx="2.5" fill="rgba(95,163,240,0.45)" />
        <Rect x="20.5" y="23" width="6" height="19" rx="2.5" fill="#5FA3F0" />
        <Rect x="30" y="16" width="6" height="26" rx="2.5" fill="#3DD68C" />
      </Svg>
      <Animated.View style={{ position: "absolute", width: size, height: size, transform: [{ translateY: sparkY }] }}>
        <Svg width={size} height={size} viewBox="0 0 52 52" fill="none">
          <Circle cx="39" cy="11" r="5.5" stroke="#3DD68C" strokeWidth="1.2" opacity={0.35} />
          <Circle cx="39" cy="11" r="2.8" fill="#3DD68C" />
        </Svg>
      </Animated.View>
    </View>
  );
}

/**
 * 100% native-driver animated top-right corner SVG for "Import your book" card on Customers:
 * Fanned contact deck with pulsing emerald sync badge.
 */
export function ImportBookCardSvg({ size = 50 }: { size?: number }) {
  const pulse = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { toValue: 1, duration: 2100, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
        Animated.timing(pulse, { toValue: 0, duration: 0, useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [pulse]);

  const sonarScale = pulse.interpolate({ inputRange: [0, 1], outputRange: [0.85, 2.0] });
  const sonarOp = pulse.interpolate({ inputRange: [0, 0.25, 1], outputRange: [0, 0.45, 0] });
  const badgeD = size * (11 / 54);

  return (
    <View style={{ width: size, height: size }}>
      <Svg width={size} height={size} viewBox="0 0 54 54" fill="none" style={{ position: "absolute" }}>
        <Rect x="8" y="15" width="28" height="30" rx="6" fill="#0B1A2E" stroke="rgba(95,163,240,0.35)" strokeWidth="1.2" />
        <Rect x="13" y="11" width="28" height="30" rx="6" fill="#102442" stroke="#5FA3F0" strokeWidth="1.4" />
        <Circle cx="20" cy="20" r="2" fill="#3DD68C" />
        <Line x1="25" y1="20" x2="35" y2="20" stroke="#FFFFFF" strokeWidth="1.5" strokeLinecap="round" />
        <Circle cx="20" cy="26.5" r="2" fill="#5FA3F0" />
        <Line x1="25" y1="26.5" x2="33" y2="26.5" stroke="rgba(255,255,255,0.65)" strokeWidth="1.4" strokeLinecap="round" />
        <Circle cx="20" cy="33" r="2" fill="#3DD68C" />
        <Line x1="25" y1="33" x2="34" y2="33" stroke="rgba(255,255,255,0.45)" strokeWidth="1.4" strokeLinecap="round" />
      </Svg>
      <Animated.View
        pointerEvents="none"
        style={{
          position: "absolute",
          left: size * (41 / 54) - badgeD / 2,
          top: size * (14 / 54) - badgeD / 2,
          width: badgeD,
          height: badgeD,
          borderRadius: badgeD / 2,
          borderWidth: 1.4,
          borderColor: "#3DD68C",
          opacity: sonarOp,
          transform: [{ scale: sonarScale }],
        }}
      />
      <Svg width={size} height={size} viewBox="0 0 54 54" fill="none" style={{ position: "absolute" }}>
        <Circle cx="41" cy="14" r="5.5" fill="#3DD68C" stroke="#0C1D35" strokeWidth="1.8" />
        <Path d="M39 14 L40.5 15.5 L43.3 12.6" stroke="#0B1A2E" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
      </Svg>
    </View>
  );
}

/**
 * 100% native-driver animated OP-1 Shield / Care Plan SVG for Build Your Plan & My Plans:
 * Gently floating shield outline with a glowing emerald tick & soft outer halo.
 */
export function PlanShieldCardSvg({ size = 46 }: { size?: number }) {
  const floatAnim = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(floatAnim, { toValue: 1, duration: 2200, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
        Animated.timing(floatAnim, { toValue: 0, duration: 2200, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [floatAnim]);

  const y = floatAnim.interpolate({ inputRange: [0, 1], outputRange: [1, -2] });

  return (
    <View style={{ width: size, height: size }}>
      <Animated.View style={{ width: size, height: size, transform: [{ translateY: y }] }}>
        <Svg width={size} height={size} viewBox="0 0 52 52" fill="none">
          <Path
            d="M26 9 L39 14.5 V25.5 C39 33.8 33.4 40.2 26 43 C18.6 40.2 13 33.8 13 25.5 V14.5 Z"
            fill="#102442"
            stroke="#5FA3F0"
            strokeWidth="1.6"
            strokeLinejoin="round"
          />
          <Path
            d="M20.5 26.2 L24.2 29.8 L32 21.8"
            stroke="#3DD68C"
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </Svg>
      </Animated.View>
    </View>
  );
}

/**
 * 100% native-driver animated hero SVG for "Get paid every Friday" (get-paid.tsx):
 * Left: floating OP-1 wireframe phone with verified Direct Debit ("DD") tick.
 * Centre: 3 staggered glowing payment pulses gliding from phone to bank.
 * Right: crisp OP-1 architectural bank with a breathing emerald £ medallion.
 */
export function FridayPayoutHeroSvg() {
  const float = useRef(new Animated.Value(0)).current;
  const pulse = useRef(new Animated.Value(0)).current;
  const dot0 = useRef(new Animated.Value(0)).current;
  const dot1 = useRef(new Animated.Value(0)).current;
  const dot2 = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    const f = Animated.loop(
      Animated.sequence([
        Animated.timing(float, { toValue: 1, duration: 2200, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
        Animated.timing(float, { toValue: 0, duration: 2200, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
      ]),
    );
    const p = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { toValue: 1, duration: 1900, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
        Animated.timing(pulse, { toValue: 0, duration: 0, useNativeDriver: true }),
      ]),
    );
    const makeStream = (val: Animated.Value, delay: number) =>
      Animated.loop(
        Animated.sequence([
          Animated.delay(delay),
          Animated.timing(val, { toValue: 1, duration: 1500, easing: Easing.inOut(Easing.cubic), useNativeDriver: true }),
          Animated.timing(val, { toValue: 0, duration: 0, useNativeDriver: true }),
          Animated.delay(Math.max(0, 900 - delay)),
        ]),
      );
    const s0 = makeStream(dot0, 0);
    const s1 = makeStream(dot1, 480);
    const s2 = makeStream(dot2, 960);

    f.start();
    p.start();
    s0.start();
    s1.start();
    s2.start();
    return () => {
      f.stop();
      p.stop();
      s0.stop();
      s1.stop();
      s2.stop();
    };
  }, [float, pulse, dot0, dot1, dot2]);

  const phoneY = float.interpolate({ inputRange: [0, 1], outputRange: [2, -3] });
  const auraScale = pulse.interpolate({ inputRange: [0, 1], outputRange: [0.85, 1.55] });
  const auraOp = pulse.interpolate({ inputRange: [0, 0.25, 1], outputRange: [0, 0.45, 0] });

  return (
    <View
      style={{
        height: 112,
        width: "100%",
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "center",
        gap: 10,
      }}
      accessibilityLabel="Direct Debit collected on phone, paid straight to your bank every Friday"
    >
      {/* Left: Floating OP-1 DD smartphone */}
      <Animated.View style={{ transform: [{ translateY: phoneY }] }}>
        <Svg width={66} height={94} viewBox="0 0 66 94" fill="none">
          <Rect x="4" y="4" width="58" height="86" rx="14" fill="#0E223D" stroke="rgba(140,192,247,0.75)" strokeWidth="1.6" />
          <Line x1="25" y1="12" x2="41" y2="12" stroke="rgba(255,255,255,0.28)" strokeWidth="2" strokeLinecap="round" />
          <Circle cx="33" cy="40" r="13" fill="rgba(61,214,140,0.14)" stroke="#3DD68C" strokeWidth="1.8" />
          <Path d="M27.5 40.3 L31.2 44 L39 36" stroke="#3DD68C" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
          <SvgText
            x="33"
            y="71"
            textAnchor="middle"
            fill="#F3F7FB"
            fontSize="13"
            fontWeight="800"
            letterSpacing="1"
            fontFamily="system-ui, -apple-system, sans-serif"
          >
            DD
          </SvgText>
        </Svg>
      </Animated.View>

      {/* Centre: Flowing Direct Debit → Friday payout stream */}
      <View style={{ width: 88, height: 34, justifyContent: "center" }}>
        <Svg width={88} height={34} viewBox="0 0 88 34" style={{ position: "absolute" }}>
          <Line
            x1="4"
            y1="17"
            x2="80"
            y2="17"
            stroke="rgba(95,163,240,0.32)"
            strokeWidth="1.6"
            strokeDasharray="4 5"
            strokeLinecap="round"
          />
          <Path
            d="M75 11.5 L82 17 L75 22.5"
            fill="none"
            stroke="#3DD68C"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </Svg>
        {[dot0, dot1, dot2].map((d, idx) => {
          const tx = d.interpolate({ inputRange: [0, 1], outputRange: [2, 72] });
          const op = d.interpolate({ inputRange: [0, 0.15, 0.85, 1], outputRange: [0, 1, 1, 0] });
          const sc = d.interpolate({ inputRange: [0, 0.5, 1], outputRange: [0.7, 1.15, 0.7] });
          return (
            <Animated.View
              key={idx}
              pointerEvents="none"
              style={{
                position: "absolute",
                left: 0,
                top: 13,
                width: 8,
                height: 8,
                borderRadius: 4,
                backgroundColor: idx === 1 ? "#3DD68C" : "#5FA3F0",
                opacity: op,
                transform: [{ translateX: tx }, { scale: sc }],
              }}
            />
          );
        })}
      </View>

      {/* Right: OP-1 architectural bank + breathing emerald £ medallion */}
      <View style={{ width: 82, height: 90, alignItems: "center", justifyContent: "center" }}>
        <Svg width={78} height={82} viewBox="0 0 78 82" fill="none">
          {/* Roof pediment */}
          <Path d="M10 30 L39 12 L68 30 Z" fill="#0E223D" stroke="#8CC0F7" strokeWidth="1.7" strokeLinejoin="round" />
          {/* Columns */}
          <Line x1="20" y1="34" x2="20" y2="58" stroke="#8CC0F7" strokeWidth="2.4" strokeLinecap="round" />
          <Line x1="33" y1="34" x2="33" y2="58" stroke="#8CC0F7" strokeWidth="2.4" strokeLinecap="round" />
          <Line x1="45" y1="34" x2="45" y2="58" stroke="#8CC0F7" strokeWidth="2.4" strokeLinecap="round" />
          <Line x1="58" y1="34" x2="58" y2="58" stroke="#8CC0F7" strokeWidth="2.4" strokeLinecap="round" />
          {/* Base plinth */}
          <Rect x="10" y="60" width="58" height="6" rx="2.5" fill="#102442" stroke="#8CC0F7" strokeWidth="1.5" />
        </Svg>

        {/* Breathing emerald £ medallion */}
        <View style={{ position: "absolute", bottom: 4, right: -2, width: 36, height: 36, alignItems: "center", justifyContent: "center" }}>
          <Animated.View
            pointerEvents="none"
            style={{
              position: "absolute",
              width: 34,
              height: 34,
              borderRadius: 17,
              borderWidth: 2,
              borderColor: "#3DD68C",
              opacity: auraOp,
              transform: [{ scale: auraScale }],
            }}
          />
          <View
            style={{
              width: 34,
              height: 34,
              borderRadius: 17,
              backgroundColor: "#3DD68C",
              borderWidth: 2.5,
              borderColor: "#0B1A2E",
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <Text style={{ fontSize: 17, fontWeight: "900", color: "#0B1A2E", lineHeight: 19 }}>£</Text>
          </View>
        </View>
      </View>
    </View>
  );
}

/**
 * 100% native-driver animated OP-1 Browser + Live Plan Snippet SVG for website.tsx
 */
export function WebsiteEmbedCardSvg({ size = 52 }: { size?: number }) {
  const float = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(float, { toValue: 1, duration: 2200, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
        Animated.timing(float, { toValue: 0, duration: 2200, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [float]);

  const badgeY = float.interpolate({ inputRange: [0, 1], outputRange: [1.5, -2.5] });

  return (
    <View style={{ width: size, height: size }}>
      <Svg width={size} height={size} viewBox="0 0 54 54" fill="none" style={{ position: "absolute" }}>
        <Rect x="4" y="9" width="44" height="34" rx="7" fill="#0E223D" stroke="#5FA3F0" strokeWidth="1.5" />
        <Line x1="4" y1="18" x2="48" y2="18" stroke="rgba(95,163,240,0.35)" strokeWidth="1.2" />
        <Circle cx="10.5" cy="13.5" r="1.4" fill="rgba(255,255,255,0.45)" />
        <Circle cx="15.5" cy="13.5" r="1.4" fill="rgba(255,255,255,0.45)" />
        <Circle cx="20.5" cy="13.5" r="1.4" fill="#3DD68C" />
        <Path d="M18 27 L13.5 31 L18 35" stroke="#5FA3F0" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
        <Path d="M30 27 L34.5 31 L30 35" stroke="#5FA3F0" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
        <Line x1="25.5" y1="25.5" x2="22.5" y2="36.5" stroke="#3DD68C" strokeWidth="1.7" strokeLinecap="round" />
      </Svg>
      <Animated.View
        pointerEvents="none"
        style={{ position: "absolute", right: 0, bottom: 2, transform: [{ translateY: badgeY }] }}
      >
        <View
          style={{
            width: 18,
            height: 18,
            borderRadius: 9,
            backgroundColor: "#3DD68C",
            borderWidth: 2,
            borderColor: "#0B1A2E",
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <Text style={{ fontSize: 10, fontWeight: "900", color: "#0B1A2E", lineHeight: 11 }}>£</Text>
        </View>
      </Animated.View>
    </View>
  );
}

/**
 * 100% native-driver animated hero SVG for the Gas Safe ID photo screen (add-id.tsx):
 * OP-1 wireframe ID card inside camera viewfinder corner brackets, with a smooth
 * emerald verification scan beam gliding over the card and a pulsing Verified tick.
 */
export function GasSafeCardHeroSvg() {
  const float = useRef(new Animated.Value(0)).current;
  const scan = useRef(new Animated.Value(0)).current;
  const pulse = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    const f = Animated.loop(
      Animated.sequence([
        Animated.timing(float, { toValue: 1, duration: 2400, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
        Animated.timing(float, { toValue: 0, duration: 2400, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
      ]),
    );
    const s = Animated.loop(
      Animated.sequence([
        Animated.timing(scan, { toValue: 1, duration: 2000, easing: Easing.inOut(Easing.cubic), useNativeDriver: true }),
        Animated.timing(scan, { toValue: 0, duration: 2000, easing: Easing.inOut(Easing.cubic), useNativeDriver: true }),
      ]),
    );
    const p = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { toValue: 1, duration: 1900, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
        Animated.timing(pulse, { toValue: 0, duration: 0, useNativeDriver: true }),
      ]),
    );
    f.start();
    s.start();
    p.start();
    return () => {
      f.stop();
      s.stop();
      p.stop();
    };
  }, [float, scan, pulse]);

  const cardY = float.interpolate({ inputRange: [0, 1], outputRange: [2, -2.5] });
  const scanY = scan.interpolate({ inputRange: [0, 1], outputRange: [12, 84] });
  const auraScale = pulse.interpolate({ inputRange: [0, 1], outputRange: [0.85, 1.55] });
  const auraOp = pulse.interpolate({ inputRange: [0, 0.25, 1], outputRange: [0, 0.45, 0] });

  return (
    <View
      style={{ height: 124, width: "100%", alignItems: "center", justifyContent: "center" }}
      accessibilityLabel="Gas Safe ID card verification"
    >
      <View style={{ width: 196, height: 118, alignItems: "center", justifyContent: "center" }}>
        {/* Camera viewfinder corner brackets */}
        <Svg width={196} height={118} viewBox="0 0 196 118" fill="none" style={{ position: "absolute" }}>
          <Path d="M8 28 V14 C8 10.7 10.7 8 14 8 H28" stroke="#5FA3F0" strokeWidth="2" strokeLinecap="round" />
          <Path d="M168 8 H182 C185.3 8 188 10.7 188 14 V28" stroke="#5FA3F0" strokeWidth="2" strokeLinecap="round" />
          <Path d="M188 90 V104 C188 107.3 185.3 110 182 110 H168" stroke="#5FA3F0" strokeWidth="2" strokeLinecap="round" />
          <Path d="M28 110 H14 C10.7 110 8 107.3 8 104 V90" stroke="#5FA3F0" strokeWidth="2" strokeLinecap="round" />
        </Svg>

        {/* Floating OP-1 Gas Safe ID card */}
        <Animated.View style={{ width: 164, height: 96, transform: [{ translateY: cardY }] }}>
          <View style={{ width: 164, height: 96, borderRadius: 13, overflow: "hidden" }}>
            <Svg width={164} height={96} viewBox="0 0 164 96" fill="none">
              <Rect x="1" y="1" width="162" height="94" rx="12" fill="#0E223D" stroke="rgba(140,192,247,0.75)" strokeWidth="1.6" />
              {/* Top header stripe */}
              <Rect x="1" y="1" width="162" height="20" rx="12" fill="rgba(95,163,240,0.16)" />
              <Line x1="1" y1="21" x2="163" y2="21" stroke="rgba(95,163,240,0.35)" strokeWidth="1" />
              <SvgText
                x="14"
                y="14.5"
                fill="#8CC0F7"
                fontSize="8.5"
                fontWeight="800"
                letterSpacing="1.2"
                fontFamily="system-ui, -apple-system, sans-serif"
              >
                GAS SAFE REGISTER
              </SvgText>
              <Circle cx="147" cy="11" r="3.5" fill="#F5B544" />

              {/* Engineer portrait box */}
              <Rect x="14" y="31" width="38" height="48" rx="6" fill="#081321" stroke="rgba(95,163,240,0.45)" strokeWidth="1.3" />
              <Circle cx="33" cy="48" r="7" stroke="#8CC0F7" strokeWidth="1.5" />
              <Path d="M21 69 C22.5 62.5 27 59.5 33 59.5 C39 59.5 43.5 62.5 45 69" stroke="#8CC0F7" strokeWidth="1.5" strokeLinecap="round" />

              {/* Licence & expiry detail lines */}
              <Line x1="64" y1="38" x2="128" y2="38" stroke="#FFFFFF" strokeWidth="2.4" strokeLinecap="round" opacity={0.9} />
              <Line x1="64" y1="49" x2="110" y2="49" stroke="rgba(159,182,208,0.65)" strokeWidth="2" strokeLinecap="round" />
              <Line x1="64" y1="62" x2="96" y2="62" stroke="#5FA3F0" strokeWidth="2" strokeLinecap="round" opacity={0.85} />
              <Line x1="64" y1="73" x2="120" y2="73" stroke="rgba(159,182,208,0.4)" strokeWidth="1.8" strokeLinecap="round" />
            </Svg>

            {/* Native-driver glowing emerald verification scan line */}
            <Animated.View
              pointerEvents="none"
              style={{
                position: "absolute",
                left: 6,
                right: 6,
                top: 0,
                height: 2.5,
                borderRadius: 2,
                backgroundColor: "#3DD68C",
                opacity: 0.72,
                transform: [{ translateY: scanY }],
              }}
            />
          </View>

          {/* Breathing Verified Member checkmark medallion */}
          <View style={{ position: "absolute", bottom: -8, right: -8, width: 34, height: 34, alignItems: "center", justifyContent: "center" }}>
            <Animated.View
              pointerEvents="none"
              style={{
                position: "absolute",
                width: 32,
                height: 32,
                borderRadius: 16,
                borderWidth: 2,
                borderColor: "#3DD68C",
                opacity: auraOp,
                transform: [{ scale: auraScale }],
              }}
            />
            <View
              style={{
                width: 32,
                height: 32,
                borderRadius: 16,
                backgroundColor: "#3DD68C",
                borderWidth: 2.5,
                borderColor: "#0B1A2E",
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <Svg width={16} height={16} viewBox="0 0 16 16" fill="none">
                <Path d="M3.2 8.2 L6.4 11.4 L13 4.8" stroke="#0B1A2E" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round" />
              </Svg>
            </View>
          </View>
        </Animated.View>
      </View>
    </View>
  );
}
