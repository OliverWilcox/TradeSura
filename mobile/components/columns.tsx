import { Children, type ReactNode } from "react";
import { View, useWindowDimensions } from "react-native";

// iPad grids. At tablet widths (Tailwind's `md`, 768pt) pages made of
// separate cards lay them out side by side in the wider `max-w-wide` column;
// below that — every phone — the same children simply stack in order, so
// phone layouts are exactly what they were before.
export const WIDE_MIN = 768;

export function useWide(): boolean {
  const { width } = useWindowDimensions();
  return width >= WIDE_MIN;
}

/** Two columns on iPad (left, right); on phones left's children then right's. */
export function Columns({ left, right, gap = 14 }: { left: ReactNode; right: ReactNode; gap?: number }) {
  const wide = useWide();
  if (!wide) {
    return (
      <>
        {left}
        {right}
      </>
    );
  }
  return (
    <View className="flex-row items-start" style={{ gap }}>
      <View className="flex-1" style={{ gap }}>
        {left}
      </View>
      <View className="flex-1" style={{ gap }}>
        {right}
      </View>
    </View>
  );
}

/** Equal-width tiles, `columns` per row on iPad; stacked on phones. */
export function Tiles({ children, columns = 2, gap = 14 }: { children: ReactNode; columns?: number; gap?: number }) {
  const wide = useWide();
  const items = Children.toArray(children).filter(Boolean);
  if (!wide) return <>{items}</>;
  const rows: ReactNode[][] = [];
  for (let i = 0; i < items.length; i += columns) rows.push(items.slice(i, i + columns));
  return (
    <View style={{ gap }}>
      {rows.map((row, r) => (
        <View key={r} className="flex-row items-stretch" style={{ gap }}>
          {row.map((item, i) => (
            <View key={i} className="flex-1">
              {item}
            </View>
          ))}
          {/* Keep a short last row's tiles the same width as the rest. */}
          {Array.from({ length: columns - row.length }, (_, i) => (
            <View key={`pad-${i}`} className="flex-1" />
          ))}
        </View>
      ))}
    </View>
  );
}
