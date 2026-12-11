import { useEffect, useState } from "react";
import { Platform, View, Text, Pressable } from "react-native";
import * as Device from "expo-device";
import { useAuth } from "@/lib/auth-context";

/**
 * Baseline root / jailbreak environment check using expo-device.
 * Runs on native production builds (skipped on web and __DEV__ simulators).
 * If a compromised environment is detected, blocks access to sensitive payout
 * and customer data and clears any active session token.
 */
export function DeviceSecurityGate() {
  const { token, signOut } = useAuth();
  const [compromised, setCompromised] = useState(false);

  useEffect(() => {
    if (Platform.OS === "web" || __DEV__) return;
    let active = true;
    Device.isRootedExperimentalAsync()
      .then((rooted) => {
        if (active && rooted) {
          setCompromised(true);
        }
      })
      .catch(() => {
        // Non-fatal if OS API is unavailable on an older device.
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (compromised && token) {
      signOut().catch(() => {});
    }
  }, [compromised, token, signOut]);

  if (!compromised) return null;

  return (
    <View
      style={{
        position: "absolute",
        top: 0,
        right: 0,
        bottom: 0,
        left: 0,
        backgroundColor: "#081321",
        alignItems: "center",
        justifyContent: "center",
        paddingHorizontal: 28,
        zIndex: 999,
      }}
      accessibilityRole="alert"
    >
      <View
        style={{
          width: "100%",
          maxWidth: 360,
          borderRadius: 20,
          borderWidth: 1,
          borderColor: "rgba(255,107,107,0.4)",
          backgroundColor: "#0E223D",
          padding: 24,
          gap: 12,
        }}
      >
        <Text style={{ fontSize: 13, fontWeight: "700", letterSpacing: 1.2, color: "#FF6B6B", textTransform: "uppercase" }}>
          Security notice
        </Text>
        <Text style={{ fontSize: 21, fontWeight: "800", color: "#F3F7FB", lineHeight: 26 }}>
          Unsupported device environment
        </Text>
        <Text style={{ fontSize: 14.5, lineHeight: 21, color: "#9FB6D0" }}>
          This device appears to be rooted or jailbroken. Because TradeSura handles customer Direct
          Debits and bank payout details, the app cannot run on modified devices.
        </Text>
        <Pressable
          onPress={() => {
            Device.isRootedExperimentalAsync()
              .then((rooted) => setCompromised(Boolean(rooted)))
              .catch(() => {});
          }}
          style={{
            marginTop: 8,
            minHeight: 48,
            borderRadius: 14,
            backgroundColor: "#FFFFFF",
            alignItems: "center",
            justifyContent: "center",
          }}
          accessibilityRole="button"
        >
          <Text style={{ fontSize: 15, fontWeight: "700", color: "#0F2140" }}>Check again</Text>
        </Pressable>
      </View>
    </View>
  );
}
