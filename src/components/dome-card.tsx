import type { ReactNode } from 'react';
import { StyleSheet, View, useWindowDimensions, type StyleProp, type ViewStyle } from 'react-native';

import { Dome, type DomeAccessory, type DomeMood } from '@/components/dome';
import { Colors, MaxContentWidth, Radius, Spacing } from '@/constants/theme';

type Props = {
  children?: ReactNode;
  mood?: DomeMood;
  accessory?: DomeAccessory;
  look?: number;
  /** Dome width as a share of the card width. */
  size?: number;
  style?: StyleProp<ViewStyle>;
};

/**
 * A card whose dome stands on its bottom edge. The dome's flat base only reads
 * as a horizon when it touches an edge; floating on the page it looks cut off.
 */
export function DomeCard({ children, mood, accessory, look, size = 0.62, style }: Props) {
  const { width } = useWindowDimensions();
  const cardWidth = Math.min(width, MaxContentWidth) - Spacing.lg * 2;

  return (
    <View style={[styles.card, style]}>
      {children && <View style={styles.body}>{children}</View>}
      <Dome width={cardWidth * size} mood={mood} accessory={accessory} look={look} />
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: Colors.surface,
    borderRadius: Radius.card,
    overflow: 'hidden',
    alignItems: 'center',
  },
  body: { padding: Spacing.lg, gap: Spacing.sm, alignSelf: 'stretch' },
});
