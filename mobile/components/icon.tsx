import { Platform } from "react-native";
import Svg, { Path } from "react-native-svg";
import { SymbolView, type SymbolWeight } from "expo-symbols";

// Build Guide v2 Part 2.4: "Icons — one native family (SF Symbols), consistent
// line weight. No emoji as icons." Every icon in the app goes through this
// component so the family stays single: SF Symbols on iOS, the matching
// Material Symbol on Android (expo-symbols renders both natively — no
// third-party icon font). Add names here, never inline a glyph or emoji.
const ICONS = {
  home: { ios: "house", android: "home" },
  customers: { ios: "person.2", android: "group" },
  reminders: { ios: "bell", android: "notifications" },
  payouts: { ios: "sterlingsign.circle", android: "currency_pound" },
  addCustomer: { ios: "person.badge.plus", android: "person_add" },
  back: { ios: "chevron.left", android: "chevron_left" },
  chevron: { ios: "chevron.right", android: "chevron_right" },
  check: { ios: "checkmark", android: "check" },
  verified: { ios: "checkmark.circle.fill", android: "check_circle" },
  service: { ios: "wrench.and.screwdriver", android: "build" },
  clock: { ios: "clock", android: "schedule" },
  referral: { ios: "hand.raised", android: "handshake" },
  plans: { ios: "list.bullet.rectangle", android: "receipt_long" },
  phone: { ios: "iphone", android: "smartphone" },
  warning: { ios: "exclamationmark.triangle", android: "warning" },
  pending: { ios: "clock.badge.exclamationmark", android: "pending" },
  growth: { ios: "chart.line.uptrend.xyaxis", android: "trending_up" },
  chat: { ios: "bubble.left", android: "chat" },
  document: { ios: "doc.text", android: "description" },
  close: { ios: "xmark", android: "close" },
  camera: { ios: "camera", android: "photo_camera" },
  invite: { ios: "heart", android: "volunteer_activism" },
  howItWorks: { ios: "checkmark.circle", android: "task_alt" },
  shop: { ios: "shippingbox", android: "inventory_2" },
  // How it works (30 Sept build notes)
  shield: { ios: "checkmark.shield", android: "verified_user" },
  calendar: { ios: "calendar", android: "calendar_month" },
  boiler: { ios: "heater.vertical", android: "water_heater" },
  coin: { ios: "sterlingsign.circle.fill", android: "currency_pound" },
  van: { ios: "box.truck", android: "local_shipping" },
  booklet: { ios: "book.closed", android: "menu_book" },
  leaflets: { ios: "doc.on.doc", android: "file_copy" },
  cards: { ios: "rectangle.stack", android: "style" },
  chevronDown: { ios: "chevron.down", android: "expand_more" },
  search: { ios: "magnifyingglass", android: "search" },
  info: { ios: "info.circle", android: "info" },
  importBook: { ios: "square.and.arrow.down", android: "download" },
  lock: { ios: "lock", android: "lock" },
  link: { ios: "link", android: "link" },
  globe: { ios: "globe", android: "language" },
  qr: { ios: "qrcode", android: "qr_code_2" },
  bulb: { ios: "lightbulb", android: "lightbulb" },
  share: { ios: "square.and.arrow.up", android: "share" },
  message: { ios: "message", android: "sms" },
  person: { ios: "person", android: "person" },
  bank: { ios: "building.columns", android: "account_balance" },
  saved: { ios: "checkmark.icloud", android: "cloud_done" },
  minus: { ios: "minus", android: "remove" },
  plus: { ios: "plus", android: "add" },
  mail: { ios: "envelope", android: "mail" },
  code: { ios: "chevron.left.forwardslash.chevron.right", android: "code" },
  pound: { ios: "sterlingsign", android: "currency_pound" },
  copy: { ios: "doc.on.doc", android: "content_copy" },
} as const;

export type IconName = keyof typeof ICONS;

const WEB_PATHS: Partial<Record<IconName, string>> = {
  check: "M5 12.5l4.5 4.5L19 7.5",
  chevron: "M9 5l7 7-7 7",
  back: "M15 5l-7 7 7 7",
  chevronDown: "M5 9l7 7 7-7",
  close: "M6 6l12 12M18 6L6 18",
  lock: "M7 11V8a5 5 0 0110 0v3M5 11h14v10H5z",
  plus: "M12 5v14M5 12h14",
  minus: "M5 12h14",
  payouts: "M12 3a9 9 0 100 18 9 9 0 000-18zM14.5 9a2.5 2.5 0 00-4.5 1.5V16M8.5 13h5M8.5 16h7",
  home: "M3.5 11L12 4l8.5 7M5.5 9.5V20h5v-5.5h3V20h5V9.5",
  customers: "M9 11a3.5 3.5 0 100-7 3.5 3.5 0 000 7zM2.5 20c0-3.6 2.9-6 6.5-6s6.5 2.4 6.5 6M16 4.6a3.5 3.5 0 010 6.3M18 14.3c2 .7 3.5 2.9 3.5 5.7",
  reminders: "M6 16.5V11a6 6 0 0112 0v5.5l1.5 1.5h-15zM10 20.5a2 2 0 004 0",
  addCustomer: "M9 11a3.5 3.5 0 100-7 3.5 3.5 0 000 7zM3 20c0-3.3 2.7-6 6-6s6 2.7 6 6M18 8v6M15 11h6",
  importBook: "M12 3v11m0 0l-4-4m4 4l4-4M4 17v2a2 2 0 002 2h12a2 2 0 002-2v-2",
  copy: "M8 8h10v12H8zM6 16H5a1 1 0 01-1-1V5a1 1 0 011-1h10a1 1 0 011 1v1",
};

export function Icon({
  name,
  size = 20,
  color = "#f3f7fb",
  weight = "medium",
}: {
  name: IconName;
  size?: number;
  color?: string;
  /** iOS-only; Android renders the regular Material weight. */
  weight?: SymbolWeight;
}) {
  const symbol = ICONS[name];
  // expo-symbols draws nothing in a browser, so in the web build (used only
  // for testing and screenshots) the few glyphs that carry meaning on their
  // own are drawn as plain strokes. Phones always get the native symbol.
  const web = Platform.OS === "web" ? WEB_PATHS[name] : undefined;
  if (web) {
    return (
      <Svg width={size} height={size} viewBox="0 0 24 24">
        <Path d={web} stroke={color} strokeWidth={weight === "bold" ? 3 : 2.2} fill="none" strokeLinecap="round" strokeLinejoin="round" />
      </Svg>
    );
  }
  return (
    <SymbolView
      name={{ ios: symbol.ios, android: symbol.android }}
      size={size}
      tintColor={color}
      weight={weight}
      resizeMode="scaleAspectFit"
    />
  );
}
