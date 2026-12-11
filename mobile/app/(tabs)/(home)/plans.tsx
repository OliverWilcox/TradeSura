import { useCallback, useState } from "react";
import { View, Text, ScrollView, RefreshControl } from "react-native";
import { useFocusEffect, useLocalSearchParams, router } from "expo-router";
import { SafeAreaView } from "react-native-safe-area-context";
import { Tiles } from "@/components/columns";
import { api, ApiError } from "@/lib/api";
import { AppHeader, Card, Pill, Tick, Button, ScreenTitle } from "@/components/ui";
import { Skeleton, Bone, TextBone } from "@/components/skeleton";
import { formatPounds } from "@/lib/earnings";
import { useAuth } from "@/lib/auth-context";
import { offerLock, readyLabel, readyNote } from "@/lib/offer-lock";
import { YearlyRule } from "@/components/yearly-rule";
import { AmbientCardGlow, PlanShieldCardSvg } from "@/components/smart-illustrations";

type Tier = {
  id: string;
  name: string;
  priceMonthlyPence: number;
  status: "DRAFT" | "LIVE" | "STOPPED";
  clauseTitles: string[];
  /** Review 4 — with the small print ("after the customer's 3rd payment"). */
  clauseLines?: { title: string; note: string | null }[];
  activePlanCount: number;
};

const FEE_RATE = 0.2;

const STATUS_PILL: Record<Tier["status"], { tone: "info" | "off"; label: (n: number) => string }> = {
  LIVE: { tone: "info", label: (n) => `Live · ${n} customer${n === 1 ? "" : "s"}` },
  STOPPED: { tone: "off", label: (n) => `Stopped · ${n} still on this plan` },
  DRAFT: { tone: "off", label: () => "Draft" },
};

// Intro line, create button and two plan cards, laid out like the real ones.
function PlansSkeleton() {
  return (
    <Skeleton label="Loading your plans" className="gap-3.5 px-4 pt-4">
      <TextBone width="75%" size={14} />
      <Bone height={48} radius={12} />
      {[0, 1].map((i) => (
        <Card key={i}>
          <View className="flex-row items-center justify-between">
            <TextBone width={120} size={16} />
            <TextBone width={70} size={16} />
          </View>
          <TextBone width="65%" size={11} style={{ marginTop: 2 }} />
          <View className="mt-2.5 gap-1">
            <TextBone width="80%" size={12} />
            <TextBone width="70%" size={12} />
            <TextBone width="55%" size={12} />
          </View>
          <Bone width={110} height={22} radius={11} style={{ marginTop: 10 }} />
          <View className="mt-3 flex-row gap-2">
            <Bone height={48} radius={12} style={{ flex: 1 }} />
            <Bone height={48} radius={12} style={{ flex: 1 }} />
          </View>
        </Card>
      ))}
    </Skeleton>
  );
}

// Build Guide v2 Part 7.3/7.4 — "My plans": the hub page. LAW: zero plans of
// any status means every door (including this one) opens the wizard
// directly — there is no empty hub screen. Once a first plan exists (draft
// or live), this is the room every door lands on, forever after.
export default function PlansHub() {
  const { from } = useLocalSearchParams<{ from?: string }>();
  const { me } = useAuth();
  const lock = offerLock(me ? { ...me, hasPlan: true } : me);
  const [tiers, setTiers] = useState<Tier[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    try {
      const data = await api<Tier[]>("/api/tiers");
      if (data.length === 0) {
        router.replace(from ? { pathname: "/plan-wizard", params: { from } } : "/plan-wizard");
        return;
      }
      setTiers(data);
      setError(null);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Couldn't load your plans.");
    }
  }, [from]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  async function onRefresh() {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  }


  if (!tiers) {
    return (
      <View className="flex-1 bg-panel">
        <SafeAreaView edges={["top"]} className="bg-iron">
          <AppHeader title="My plans" wide />
        </SafeAreaView>
        {error ? (
          <View className="flex-1 items-center justify-center">
            <Text className="px-6 text-center font-sans text-sm text-danger">{error}</Text>
          </View>
        ) : (
          <PlansSkeleton />
        )}
      </View>
    );
  }

  return (
    <View className="flex-1 bg-panel">
      <SafeAreaView edges={["top"]} className="bg-iron">
        <AppHeader title="My plans" wide />
      </SafeAreaView>
      <ScrollView
        className="flex-1"
        contentContainerClassName="gap-3.5 px-4 pb-8 pt-4 w-full max-w-content self-center md:max-w-wide md:pt-8"
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
      >
        <View className="flex-row items-start justify-between gap-3">
          <View className="flex-1">
            <ScreenTitle
              title="My plans"
              intro={
                tiers.some((t) => t.status === "LIVE")
                  ? "Your live plans are ready to offer to your customers."
                  : "Finish your plan to start offering it to customers."
              }
            />
          </View>
          <PlanShieldCardSvg size={48} />
        </View>

        {/* The builder's Step 1 starter chips replace the old quick-start
            picker that used to open here. */}
        <Button className="md:self-start md:px-10" onPress={() => router.push("/plan-wizard")}>
          ＋ Create a new plan
        </Button>


        {error && <Text className="font-sans text-sm text-danger">{error}</Text>}

        {/* iPad: plans two across, cards in a row matched in height. */}
        <Tiles>
        {tiers.map((t) => {
          const fee = Math.floor(t.priceMonthlyPence * FEE_RATE); // rounded down, engineer's favour
          const pill =
            t.status === "LIVE" && lock ? { tone: "info" as const, label: () => readyLabel() } : STATUS_PILL[t.status];
          const lines = t.clauseLines ?? t.clauseTitles.map((title) => ({ title, note: null }));
          return (
            <Card key={t.id} className="overflow-hidden md:flex-1">
              {t.status === "LIVE" && (
                <AmbientCardGlow id={`plan-${t.id}`} primary="#3DD68C" secondary="#5FA3F0" intensity={0.14} />
              )}
              <View className="flex-row items-baseline justify-between">
                <Text className="font-bold text-[17px] text-ink">{t.name}</Text>
                {t.priceMonthlyPence > 0 ? (
                  <Text className="tabular-nums font-extrabold text-ok">
                    {formatPounds(t.priceMonthlyPence)}
                    <Text className="text-[13px] font-bold text-muted">/month</Text>
                  </Text>
                ) : (
                  // 30 Oct §5 — a draft's price starts blank.
                  <Text className="text-[13px] text-muted">No price yet</Text>
                )}
              </View>
              {t.priceMonthlyPence > 0 && (
                <Text className="mt-0.5 tabular-nums text-[13px] text-muted">
                  You keep £{((t.priceMonthlyPence - fee) / 100).toFixed(2)} a month per customer.
                </Text>
              )}
              <View className="mt-2.5 gap-1">
                {lines.map((line) => (
                  <View key={line.title} className="flex-row items-start gap-2">
                    <Tick size={12} />
                    <View className="flex-1">
                      <Text className="text-[14px] text-ink">{line.title}</Text>
                      {line.note ? <Text className="text-[13px] text-muted">{line.note}</Text> : null}
                    </View>
                  </View>
                ))}
              </View>
              <View className="mt-2.5">
                <Pill tone={pill.tone}>{pill.label(t.activePlanCount)}</Pill>
                {t.status === "LIVE" && lock && readyNote(lock) ? (
                  <Text className="mt-1.5 text-[13px] leading-[18px] text-muted">{readyNote(lock)}</Text>
                ) : null}
              </View>
              {/* Pins the buttons to the card bottom when a row is height-matched. */}
              <View className="md:flex-1" />
              {t.status === "DRAFT" ? (
                <Button
                  className="mt-3"
                  onPress={() => router.push({ pathname: "/plan-wizard", params: { tierId: t.id } })}
                >
                  Finish plan
                </Button>
              ) : (
                <View className="mt-3 flex-row gap-2">
                  <Button
                    variant="ghost"
                    className="flex-1"
                    onPress={() => router.push({ pathname: "/tier/[tierId]", params: { tierId: t.id } })}
                  >
                    Edit plan
                  </Button>
                  <Button
                    variant="ghost"
                    className="flex-1"
                    onPress={() =>
                      router.push({
                        pathname: "/(tabs)/(customers)/customers",
                        params: { tierId: t.id, planName: t.name },
                      })
                    }
                  >
                    View customers
                  </Button>
                </View>
              )}
            </Card>
          );
        })}
        </Tiles>
        {tiers.some((t) => t.status !== "DRAFT") && <YearlyRule />}
      </ScrollView>
    </View>
  );
}
