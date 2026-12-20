import { Image } from 'expo-image';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import AppBlocker from '@modules/app-blocker';

import { AppText } from '@/components/app-text';
import { Colors } from '@/constants/theme';

const ICON_PX = 96;
const cache = new Map<string, string | null>();

function iconFor(packageName: string): string | null {
  if (!cache.has(packageName)) {
    let uri: string | null = null;
    try {
      uri = AppBlocker?.getAppIcon(packageName, ICON_PX) ?? null;
    } catch {
      uri = null;
    }
    cache.set(packageName, uri);
  }
  return cache.get(packageName) ?? null;
}

/** An installed app's own launcher icon; its first letter when the icon can't be read. */
export function AppIcon({ packageName, label, size = 40 }: { packageName: string; label: string; size?: number }) {
  const [uri] = useState(() => iconFor(packageName));
  const radius = size * 0.28;
  if (uri) {
    return <Image source={{ uri }} style={{ width: size, height: size, borderRadius: radius }} accessibilityIgnoresInvertColors />;
  }
  return (
    <View style={[styles.fallback, { width: size, height: size, borderRadius: radius }]}>
      <AppText variant="bodyStrong">{(label.trim()[0] ?? '?').toUpperCase()}</AppText>
    </View>
  );
}

/** A rule's apps as a row of slightly overlapping icons; past `max`, a "+N" chip. */
export function AppIconStack({
  packages,
  names,
  size = 40,
  max = 4,
}: {
  packages: string[];
  names: Record<string, string>;
  size?: number;
  max?: number;
}) {
  if (packages.length === 0) return null;
  const shown = packages.slice(0, max);
  const extra = packages.length - shown.length;
  return (
    <View style={styles.stack}>
      {shown.map((p, i) => (
        <View key={p} style={[styles.ring, { borderRadius: size * 0.28 + 2, marginLeft: i === 0 ? 0 : -size * 0.3 }]}>
          <AppIcon packageName={p} label={names[p] ?? p} size={size} />
        </View>
      ))}
      {extra > 0 && (
        <View
          style={[
            styles.ring,
            styles.fallback,
            { width: size + 4, height: size + 4, borderRadius: size * 0.28 + 2, marginLeft: -size * 0.3 },
          ]}>
          <AppText variant="small">+{extra}</AppText>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  fallback: { backgroundColor: Colors.surfaceHigh, alignItems: 'center', justifyContent: 'center' },
  stack: { flexDirection: 'row', alignItems: 'center' },
  // The card colour around each icon, so overlapping icons stay apart.
  ring: { borderWidth: 2, borderColor: Colors.surface, backgroundColor: Colors.surface },
});
