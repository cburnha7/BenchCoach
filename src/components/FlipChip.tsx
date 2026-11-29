import React from 'react';
import { Pressable, StyleSheet, Text, type StyleProp, type ViewStyle } from 'react-native';
import * as Haptics from 'expo-haptics';
import { theme, radius } from '../lib/theme';

type Props = {
  /** The current choice, spelled out ("Half court", "Offense"). */
  value: string;
  onFlip: () => void;
  style?: StyleProp<ViewStyle>;
};

/**
 * A two-way choice shown as a chip: the current value with a swap arrow, tap
 * to flip to the other one. Deliberately unlike the on/off switches — a
 * choice between two courts or two sides isn't "on" or "off".
 */
export function FlipChip({ value, onFlip, style }: Props) {
  return (
    <Pressable
      style={({ pressed }) => [styles.chip, style, pressed && styles.pressed]}
      onPress={() => {
        void Haptics.selectionAsync();
        onFlip();
      }}
      hitSlop={4}
    >
      <Text style={styles.arrow}>⇄</Text>
      <Text style={styles.text} numberOfLines={1}>
        {value}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    paddingHorizontal: 10,
    borderRadius: radius.md,
    backgroundColor: theme.surface,
    borderWidth: 1,
    borderColor: theme.border,
  },
  pressed: { opacity: 0.85 },
  arrow: { color: theme.live, fontSize: 16, fontWeight: '800' },
  text: { color: theme.text, fontSize: 13.5, fontWeight: '800', flexShrink: 1 },
});
