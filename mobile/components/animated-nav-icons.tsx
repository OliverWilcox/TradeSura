import { useEffect, useRef } from "react";
import { Animated, Easing, View } from "react-native";
import Svg, {
  Circle,
  Defs,
  Line,
  LinearGradient as SvgGradient,
  Path,
  Stop,
  Text as SvgText,
} from "react-native-svg";

const ACTIVE = "#5FA3F0";
const IDLE = "#6E86A3";

// Every nav icon animation runs 100% on the native UI/GPU thread
// (`useNativeDriver: true` via layered Animated.View transforms & opacity)
// so tab switches stay locked at 60/120fps with zero JS-bridge SVG lag.

/** Animated Home tab icon: native-driver roof lift + emerald gable dot bloom */
function HomeNavIcon({ focused }: { focused: boolean }) {
  const roofY = useRef(new Animated.Value(0)).current;
  const dot = useRef(new Animated.Value(focused ? 1 : 0)).current;

  useEffect(() => {
    roofY.stopAnimation();
    dot.stopAnimation();

    Animated.spring(dot, {
      toValue: focused ? 1 : 0,
      friction: 7,
      tension: 120,
      useNativeDriver: true,
    }).start();

    if (focused) {
      roofY.setValue(0);
      Animated.sequence([
        Animated.timing(roofY, {
          toValue: -2,
          duration: 140,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: true,
        }),
        Animated.spring(roofY, {
          toValue: 0,
          friction: 6.5,
          tension: 140,
          useNativeDriver: true,
        }),
      ]).start();
    } else {
      roofY.setValue(0);
    }
  }, [focused, roofY, dot]);

  const stroke = focused ? ACTIVE : IDLE;
  const dotScale = dot.interpolate({ inputRange: [0, 1], outputRange: [0.01, 1] });

  return (
    <View style={{ width: 24, height: 24 }}>
      {/* Static house walls + doorway */}
      <Svg width={24} height={24} viewBox="0 0 24 24" style={{ position: "absolute" }}>
        {focused && (
          <Path d="M5.5 10.5 L12 5 L18.5 10.5 V19.5 H5.5 Z" fill={ACTIVE} opacity={0.18} />
        )}
        <Path
          d="M5.5 10.2 V19 C5.5 19.8 6.2 20.5 7 20.5 H17 C17.8 20.5 18.5 19.8 18.5 19 V10.2"
          fill="none"
          stroke={stroke}
          strokeWidth={focused ? 1.9 : 1.7}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <Path
          d="M9.8 20.5 V15.2 C9.8 14.3 10.5 13.6 11.4 13.6 H12.6 C13.5 13.6 14.2 14.3 14.2 15.2 V20.5"
          fill="none"
          stroke={stroke}
          strokeWidth={focused ? 1.8 : 1.6}
          strokeLinecap="round"
        />
      </Svg>

      {/* Native-driver animated pitched roof */}
      <Animated.View
        pointerEvents="none"
        style={{ position: "absolute", width: 24, height: 24, transform: [{ translateY: roofY }] }}
      >
        <Svg width={24} height={24} viewBox="0 0 24 24">
          <Path
            d="M3.2 11.2 L12 3.8 L20.8 11.2"
            fill="none"
            stroke={stroke}
            strokeWidth={focused ? 2 : 1.75}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </Svg>
      </Animated.View>

      {/* Native-driver emerald gable dot */}
      <Animated.View
        pointerEvents="none"
        style={{
          position: "absolute",
          left: 10.1,
          top: 7.9,
          width: 3.8,
          height: 3.8,
          borderRadius: 1.9,
          backgroundColor: "#3DD68C",
          opacity: dot,
          transform: [{ scale: dotScale }],
        }}
      />
    </View>
  );
}

/** Animated Customers tab icon: native-driver sliding secondary silhouette */
function CustomersNavIcon({ focused }: { focused: boolean }) {
  const anim = useRef(new Animated.Value(focused ? 1 : 0)).current;

  useEffect(() => {
    anim.stopAnimation();
    Animated.spring(anim, {
      toValue: focused ? 1 : 0,
      friction: 7.5,
      tension: 110,
      useNativeDriver: true,
    }).start();
  }, [focused, anim]);

  const sideX = anim.interpolate({ inputRange: [0, 1], outputRange: [-2.4, 0] });
  const sideOp = anim.interpolate({ inputRange: [0, 1], outputRange: [0.72, 1] });
  const stroke = focused ? ACTIVE : IDLE;

  return (
    <View style={{ width: 24, height: 24 }}>
      {/* Native-driver sliding secondary silhouette (emerald accent when active) */}
      <Animated.View
        pointerEvents="none"
        style={{
          position: "absolute",
          width: 24,
          height: 24,
          opacity: sideOp,
          transform: [{ translateX: sideX }],
        }}
      >
        <Svg width={24} height={24} viewBox="0 0 24 24">
          <Circle
            cx="16.8"
            cy="8.3"
            r="2.6"
            fill={focused ? "#3DD68C" : "none"}
            fillOpacity={focused ? 0.22 : 0}
            stroke={focused ? "#3DD68C" : IDLE}
            strokeWidth={focused ? 1.85 : 1.55}
          />
          <Path
            d="M17.4 13.8 C19.6 14.2 21.2 15.9 21.4 18.4"
            fill="none"
            stroke={focused ? "#3DD68C" : IDLE}
            strokeWidth={focused ? 1.85 : 1.55}
            strokeLinecap="round"
          />
        </Svg>
      </Animated.View>

      {/* Primary customer head + shoulders */}
      <Svg width={24} height={24} viewBox="0 0 24 24" style={{ position: "absolute" }}>
        {focused && (
          <>
            <Circle cx="9.2" cy="7.8" r="3.4" fill={ACTIVE} opacity={0.18} />
            <Path d="M3 19.5 C3 16 5.7 13.6 9.2 13.6 C12.7 13.6 15.4 16 15.4 19.5 Z" fill={ACTIVE} opacity={0.18} />
          </>
        )}
        <Circle
          cx="9.2"
          cy="7.8"
          r="3.4"
          fill="none"
          stroke={stroke}
          strokeWidth={focused ? 1.95 : 1.7}
        />
        <Path
          d="M3 19.5 C3 16 5.7 13.6 9.2 13.6 C12.7 13.6 15.4 16 15.4 19.5"
          fill="none"
          stroke={stroke}
          strokeWidth={focused ? 1.95 : 1.7}
          strokeLinecap="round"
        />
      </Svg>
    </View>
  );
}

/** Animated Reminders tab icon: 100% native-driver pendulum bell swing + sound waves */
function RemindersNavIcon({ focused }: { focused: boolean }) {
  const swing = useRef(new Animated.Value(0)).current;
  const wave = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    swing.stopAnimation();
    wave.stopAnimation();

    if (focused) {
      swing.setValue(0);
      wave.setValue(0);
      Animated.parallel([
        Animated.sequence([
          Animated.timing(swing, { toValue: 1, duration: 130, easing: Easing.out(Easing.sin), useNativeDriver: true }),
          Animated.timing(swing, { toValue: -0.75, duration: 180, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
          Animated.timing(swing, { toValue: 0.42, duration: 160, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
          Animated.timing(swing, { toValue: -0.16, duration: 130, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
          Animated.timing(swing, { toValue: 0, duration: 110, easing: Easing.out(Easing.sin), useNativeDriver: true }),
        ]),
        Animated.sequence([
          Animated.timing(wave, { toValue: 1, duration: 180, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
          Animated.timing(wave, { toValue: 0, duration: 420, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
        ]),
      ]).start();
    } else {
      swing.setValue(0);
      wave.setValue(0);
    }
  }, [focused, swing, wave]);

  const rot = swing.interpolate({ inputRange: [-1, 1], outputRange: ["-14deg", "14deg"] });
  const waveScale = wave.interpolate({ inputRange: [0, 1], outputRange: [0.92, 1.08] });
  const stroke = focused ? ACTIVE : IDLE;

  return (
    <View style={{ width: 24, height: 24 }}>
      {/* Native-driver emerald sound wave shimmer */}
      <Animated.View
        pointerEvents="none"
        style={{
          position: "absolute",
          width: 24,
          height: 24,
          opacity: wave,
          transform: [{ scale: waveScale }],
        }}
      >
        <Svg width={24} height={24} viewBox="0 0 24 24">
          <Path d="M4.2 6.8 C3.1 8.1 2.7 9.6 2.8 11.2" fill="none" stroke="#3DD68C" strokeWidth="1.6" strokeLinecap="round" />
          <Path d="M19.8 6.8 C20.9 8.1 21.3 9.6 21.2 11.2" fill="none" stroke="#3DD68C" strokeWidth="1.6" strokeLinecap="round" />
        </Svg>
      </Animated.View>

      {/* Native-driver swinging bell with emerald clapper accent when active */}
      <Animated.View style={{ width: 24, height: 24, transform: [{ rotateZ: rot }] }}>
        <Svg width={24} height={24} viewBox="0 0 24 24">
          {focused && (
            <Path
              d="M6.4 16 V10.6 C6.4 7.5 8.9 5 12 5 C15.1 5 17.6 7.5 17.6 10.6 V16 L19.2 17.6 H4.8 Z"
              fill={ACTIVE}
              opacity={0.18}
            />
          )}
          <Path
            d="M6.4 16 V10.6 C6.4 7.5 8.9 5 12 5 C15.1 5 17.6 7.5 17.6 10.6 V16 L19.2 17.6 H4.8 L6.4 16 Z"
            fill="none"
            stroke={stroke}
            strokeWidth={focused ? 1.9 : 1.7}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <Line x1="12" y1="3" x2="12" y2="5" stroke={focused ? "#3DD68C" : stroke} strokeWidth={focused ? 2 : 1.7} strokeLinecap="round" />
          <Path
            d="M9.8 19.6 C10.3 20.6 11.1 21.1 12 21.1 C12.9 21.1 13.7 20.6 14.2 19.6"
            fill="none"
            stroke={focused ? "#3DD68C" : stroke}
            strokeWidth={focused ? 2 : 1.7}
            strokeLinecap="round"
          />
        </Svg>
      </Animated.View>
    </View>
  );
}

/** Animated Payouts tab icon: 100% native-driver TradeSura gradient arc spin around £ */
function PayoutsNavIcon({ focused }: { focused: boolean }) {
  const spin = useRef(new Animated.Value(focused ? 1 : 0)).current;

  useEffect(() => {
    spin.stopAnimation();
    if (focused) {
      spin.setValue(0);
      Animated.spring(spin, {
        toValue: 1,
        friction: 7.5,
        tension: 85,
        useNativeDriver: true,
      }).start();
    } else {
      Animated.timing(spin, {
        toValue: 0,
        duration: 180,
        useNativeDriver: true,
      }).start();
    }
  }, [focused, spin]);

  const rot = spin.interpolate({ inputRange: [0, 1], outputRange: ["-135deg", "0deg"] });
  const arcScale = spin.interpolate({ inputRange: [0, 1], outputRange: [0.88, 1] });
  const stroke = focused ? ACTIVE : IDLE;

  return (
    <View style={{ width: 24, height: 24 }}>
      {/* Base ring + £ */}
      <Svg width={24} height={24} viewBox="0 0 24 24" style={{ position: "absolute" }}>
        {focused && <Circle cx="12" cy="12" r="9" fill="#3DD68C" opacity={0.14} />}
        <Circle
          cx="12"
          cy="12"
          r="9"
          fill="none"
          stroke={focused ? "rgba(95,163,240,0.28)" : IDLE}
          strokeWidth={focused ? 1.9 : 1.7}
        />
        <SvgText
          x="12"
          y="15.8"
          textAnchor="middle"
          fill={focused ? "#3DD68C" : stroke}
          fontSize="11.5"
          fontWeight="800"
          fontFamily="system-ui, -apple-system, sans-serif"
        >
          £
        </SvgText>
      </Svg>

      {/* Native-driver spinning TradeSura emerald-to-blue arc */}
      <Animated.View
        pointerEvents="none"
        style={{
          position: "absolute",
          width: 24,
          height: 24,
          opacity: spin,
          transform: [{ rotateZ: rot }, { scale: arcScale }],
        }}
      >
        <Svg width={24} height={24} viewBox="0 0 24 24">
          <Defs>
            <SvgGradient id="navPayoutArc" x1="0" y1="0" x2="1" y2="1">
              <Stop offset="0" stopColor="#3DD68C" />
              <Stop offset="1" stopColor="#5FA3F0" />
            </SvgGradient>
          </Defs>
          <Path
            d="M12 3 A9 9 0 1 1 3.9 16"
            fill="none"
            stroke="url(#navPayoutArc)"
            strokeWidth="2.1"
            strokeLinecap="round"
          />
        </Svg>
      </Animated.View>
    </View>
  );
}

/** Dispatches the matching native-driver animated SVG icon for a bottom tab route name */
export function AnimatedTabIcon({ routeName, focused }: { routeName: string; focused: boolean }) {
  switch (routeName) {
    case "(home)":
      return <HomeNavIcon focused={focused} />;
    case "(customers)":
      return <CustomersNavIcon focused={focused} />;
    case "jobs":
      return <RemindersNavIcon focused={focused} />;
    case "payouts":
      return <PayoutsNavIcon focused={focused} />;
    default:
      return <HomeNavIcon focused={focused} />;
  }
}
