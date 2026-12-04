import { useCallback, useState } from "react";
import { View, Text, Pressable, Alert } from "react-native";
import { router, useFocusEffect, useLocalSearchParams } from "expo-router";
import { SafeAreaView } from "react-native-safe-area-context";
import { api, ApiError } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import { AppHeader, Card, Micro, Pill, RowLine, Chevron, Button } from "@/components/ui";
import { Skeleton, Bone, RowBone } from "@/components/skeleton";
import { formatPounds } from "@/lib/earnings";
import { offerLock, readyLabel, readyNote } from "@/lib/offer-lock";

// Build Guide v2 Part 7.4 — "Edit plan": three rows, each opening its wizard
// step pre-filled, plus the stop/start toggle. This screen is a menu into
// the wizard (mobile/app/(tabs)/(home)/plan-wizard.tsx), not an editor
// itself — "One builder, every door."
type TierDetail = {
  name: string;
  priceMonthlyPence: number;
  status: "DRAFT" | "LIVE" | "STOPPED";
  clauseIds: string[];
};

const STATUS_PILL: Record<TierDetail["status"], { tone: "info" | "off"; label: (n: number) => string }> = {
  LIVE: { tone: "info", label: (n) => `Live · ${n} customer${n === 1 ? "" : "s"}` },
  STOPPED: { tone: "off", label: (n) => `Stopped · ${n} still on this plan` },
  DRAFT: { tone: "off", label: () => "Draft" },
};

export default function EditPlan() {
  const { me, refreshMe } = useAuth();
  const { tierId } = useLocalSearchParams<{ tierId: string }>();
  const [tier, setTier] = useState<TierDetail | null>(null);
  const [activePlanCount, setActivePlanCount] = useState(0);
  const [everHadCustomer, setEverHadCustomer] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const data = await api<{
        tier: TierDetail;
        activePlanCount: number;
        everHadCustomer: boolean;
      }>(`/api/tiers/${tierId}`);
      setTier(data.tier);
      setActivePlanCount(data.activePlanCount);
      setEverHadCustomer(data.everHadCustomer);
      setLoadError(null);
    } catch (e) {
      setLoadError(e instanceof ApiError ? e.message : "Couldn't load this plan.");
    }
  }, [tierId]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  function openStep(step: 1 | 2 | 3) {
    router.push({ pathname: "/plan-wizard", params: { tierId, editStep: String(step) } });
  }

  async function toggleStatus(action: "stop" | "start") {
    setBusy(true);
    setError(null);
    try {
      await api(`/api/tiers/${tierId}/status`, { method: "POST", body: JSON.stringify({ action }) });
      await Promise.all([load(), refreshMe()]);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Couldn't update this plan.");
    } finally {
      setBusy(false);
    }
  }

  function confirmStop() {
    Alert.alert(
      "Stop offering this plan?",
      "Customers already on it keep their plan, untouched. You can start offering it again any time.",
      [
        { text: "Cancel", style: "cancel" },
        { text: "Stop offering", style: "destructive", onPress: () => toggleStatus("stop") },
      ],
    );
  }

  async function deleteDraft() {
    const draft = tier?.status === "DRAFT";
    Alert.alert(
      draft ? "Delete this draft?" : "Delete this plan?",
      draft
        ? "It's never been offered — this can't be undone."
        : "No customer has ever joined it, so it can go. This can't be undone.",
      [
      { text: "Cancel", style: "cancel" },
      {
        text: "Delete",
        style: "destructive",
        onPress: async () => {
          setBusy(true);
          try {
            await api(`/api/tiers/${tierId}`, { method: "DELETE" });
            router.replace("/(tabs)/(home)/plans");
          } catch (e) {
            setError(e instanceof ApiError ? e.message : "Couldn't delete this plan.");
          } finally {
            setBusy(false);
          }
        },
      },
      ],
    );
  }

  if (loadError) {
    return (
      <View className="flex-1 bg-panel">
        <SafeAreaView edges={["top"]} className="bg-iron">
          <AppHeader title="Edit plan" />
        </SafeAreaView>
        <View className="w-full max-w-content flex-1 items-center justify-center gap-3 self-center px-6">
          <Text className="font-sans text-sm text-danger">{loadError}</Text>
          <Button onPress={load} variant="ghost" className="w-full">
            Try again
          </Button>
        </View>
      </View>
    );
  }

  if (!tier) {
    return (
      <View className="flex-1 bg-panel">
        <SafeAreaView edges={["top"]} className="bg-iron">
          <AppHeader title="Edit plan" />
        </SafeAreaView>
        <Skeleton label="Loading plan" className="gap-2.5 px-4 pt-4">
          <Bone width={110} height={22} radius={11} />
          <Card>
            <RowBone left={120} right={10} />
            <RowBone left={50} right={70} />
            <RowBone left={50} right={10} last />
          </Card>
        </Skeleton>
      </View>
    );
  }

  const lock = offerLock(me ? { ...me, hasPlan: true } : me);
  const pill =
    tier.status === "LIVE" && lock ? { tone: "info" as const, label: () => readyLabel() } : STATUS_PILL[tier.status];

  return (
    <View className="flex-1 bg-panel">
      <SafeAreaView edges={["top"]} className="bg-iron">
        <AppHeader title={tier.name} />
      </SafeAreaView>
      <View className="w-full max-w-content gap-2.5 self-center px-4 pb-8 pt-4 md:pt-8">
        <Pill tone={pill.tone}>{pill.label(activePlanCount)}</Pill>
        {tier.status === "LIVE" && lock && readyNote(lock) ? (
          <Text className="text-[13px] leading-[18px] text-muted">{readyNote(lock)}</Text>
        ) : null}

        {activePlanCount > 0 && (
          <Card className="border-warn-tint bg-warn-tint">
            <Text className="font-sans text-[13px] text-warn">
              Changes apply to new customers — your {activePlanCount} current customer
              {activePlanCount === 1 ? "" : "s"} keep what they signed up for. To change what they
              pay, use the annual price review below.
            </Text>
          </Card>
        )}

        <Card>
          <Pressable onPress={() => openStep(1)}>
            <RowLine left="What's included" right={<Chevron />} />
          </Pressable>
          <Pressable onPress={() => openStep(2)}>
            <RowLine
              left="Price"
              right={
                <View className="flex-row items-center gap-1.5">
                  <Text className={`tabular-nums text-sm ${tier.priceMonthlyPence > 0 ? "text-ok" : "text-muted"}`}>
                    {tier.priceMonthlyPence > 0 ? `${formatPounds(tier.priceMonthlyPence)}/mo` : "Not set yet"}
                  </Text>
                  <Chevron />
                </View>
              }
            />
          </Pressable>
          <Pressable onPress={() => openStep(3)}>
            <RowLine
              left="Name"
              right={
                <View className="flex-row items-center gap-1.5">
                  <Text className="text-sm text-ink" numberOfLines={1}>
                    {tier.name}
                  </Text>
                  <Chevron />
                </View>
              }
            />
          </Pressable>
        </Card>

        {/* Build Review 2, ruling 3 — the only way to change what existing
            customers pay: once a year, with 30 days' notice. */}
        {activePlanCount > 0 && (
          <Card>
            <Pressable onPress={() => router.push({ pathname: "/price-review", params: { tierId } })}>
              <RowLine left="Annual price review" right={<Chevron />} />
            </Pressable>
          </Card>
        )}

        {error && <Text className="font-sans text-sm text-danger">{error}</Text>}

        {tier.status === "LIVE" && (
          <Pressable onPress={confirmStop} disabled={busy} className="items-center py-2.5">
            <Text className="font-sans text-sm text-muted">Stop offering this plan</Text>
          </Pressable>
        )}
        {tier.status === "STOPPED" && (
          <Button variant="ghost" onPress={() => toggleStatus("start")} disabled={busy}>
            Start offering again
          </Button>
        )}
        {/* Review 4 — any plan that's never had a customer can be deleted. */}
        {!everHadCustomer && (
          <Pressable onPress={deleteDraft} disabled={busy} className="items-center py-2.5">
            <Text className="font-sans text-sm text-danger">
              {tier.status === "DRAFT" ? "Delete this draft" : "Delete this plan"}
            </Text>
          </Pressable>
        )}
        <Micro className="text-center">
          A plan that&apos;s ever had a customer can be stopped, never deleted.
        </Micro>
      </View>
    </View>
  );
}
