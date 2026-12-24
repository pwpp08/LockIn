import {
  TabList,
  TabSlot,
  TabTrigger,
  Tabs,
  type TabListProps,
  type TabTriggerSlotProps,
} from 'expo-router/ui';
import { Platform, Pressable, StyleSheet, View } from 'react-native';
import { useKeyboardState } from 'react-native-keyboard-controller';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppText } from '@/components/app-text';
import { Colors, Radius, Spacing } from '@/constants/theme';

const ALL_TABS = [
  { name: 'ma', href: '/', label: 'Ma' },
  { name: 'idozito', href: '/idozito', label: 'Időzítő' },
  { name: 'jegyzetek', href: '/jegyzetek', label: 'Jegyzetek' },
  { name: 'zarak', href: '/zarak', label: 'Zárak' },
] as const;

// App locks only exist on the phone, so the computer (web) version has no Zárak tab.
const TABS = Platform.OS === 'web' ? ALL_TABS.filter((tab) => tab.name !== 'zarak') : ALL_TABS;

export default function TabsLayout() {
  // TabList must be a direct child of Tabs, so the positioning wrapper lives in TabBar.
  return (
    <Tabs style={styles.root}>
      {/* By default the slot can't shrink, so on web a long screen grows the page instead of scrolling. */}
      <TabSlot style={styles.slot} />
      <TabList asChild>
        <TabBar>
          {TABS.map((tab) => (
            <TabTrigger key={tab.name} name={tab.name} href={tab.href} asChild>
              <TabButton>{tab.label}</TabButton>
            </TabTrigger>
          ))}
        </TabBar>
      </TabList>
    </Tabs>
  );
}

function TabBar({ children, style: _style, ...props }: TabListProps) {
  const insets = useSafeAreaInsets();
  // While typing, the editing toolbar sits above the keyboard; the tabs would only crowd it.
  const typing = useKeyboardState((state) => state.isVisible);
  if (typing && Platform.OS !== 'web') return null;
  return (
    <View
      pointerEvents="box-none"
      style={[styles.barWrap, { paddingBottom: Math.max(insets.bottom, Spacing.md) }]}>
      <View {...props} accessibilityRole="tablist" style={styles.bar}>
        {children}
      </View>
    </View>
  );
}

// The trigger's ref is typed for View, not Pressable; the tab works without it.
function TabButton({ children, isFocused, ref: _ref, ...props }: TabTriggerSlotProps) {
  return (
    <Pressable
      {...props}
      accessibilityRole="tab"
      accessibilityState={{ selected: isFocused }}
      style={[styles.tab, isFocused && styles.tabActive]}>
      <AppText variant="small" color={isFocused ? 'onAccent' : 'ink'} style={styles.tabLabel}>
        {children}
      </AppText>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  slot: { flexShrink: 1, flexGrow: 1, flexBasis: 0, minHeight: 0 },
  root: { flex: 1, backgroundColor: Colors.bg },
  barWrap: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: 'center',
    paddingHorizontal: Spacing.md,
    // Solid behind the pill, so half a button never pokes out under it.
    paddingTop: Spacing.sm,
    backgroundColor: Colors.bg,
  },
  bar: {
    flexDirection: 'row',
    gap: Spacing.xs,
    padding: 6,
    borderRadius: Radius.pill,
    backgroundColor: Colors.surface,
    width: '100%',
    maxWidth: 480,
  },
  tab: {
    flex: 1,
    minHeight: 48,
    borderRadius: Radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tabActive: { backgroundColor: Colors.blue },
  tabLabel: { fontSize: 14 },
});
