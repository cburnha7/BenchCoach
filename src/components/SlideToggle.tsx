import React, { useEffect, useRef } from 'react';
import {
  Animated,
  Pressable,
  StyleSheet,
  Text,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import * as Haptics from 'expo-haptics';
import { theme, radius, mix } from '../lib/theme';

const TRACK_W = 40;
const TRACK_H = 24;
const THUMB = 20;
const PAD = 2;

type Props = {
  /** Thumb on the right: "on" for a switch, the right-hand end for `ends`. */
  on: boolean;
  onToggle: () => void;
  label: string;
  style?: StyleProp<ViewStyle>;
};

/**
 * An on/off switch for the basketball bar: iPhone-style (green fill, white
 * thumb slides right when on), label on the left. Two-way choices use
 * FlipChip instead, so they don't read as on/off.
 */
export function SlideToggle({ on, onToggle, label, style }: Props) {
  const x = useRef(new Animated.Value(on ? 1 : 0)).current;
  useEffect(() => {
    Animated.timing(x, { toValue: on ? 1 : 0, duration: 160, useNativeDriver: true }).start();
  }, [on, x]);
  const translateX = x.interpolate({
    inputRange: [0, 1],
    outputRange: [PAD, TRACK_W - THUMB - PAD],
  });
  const track = (
    <View style={[styles.track, on && styles.trackOn]}>
      <Animated.View style={[styles.thumb, { transform: [{ translateX }] }]} />
    </View>
  );

  return (
    <Pressable
      style={({ pressed }) => [styles.box, style, pressed && styles.pressed]}
      onPress={() => {
        void Haptics.selectionAsync();
        onToggle();
      }}
      hitSlop={4}
    >
      <View style={styles.labelRow}>
        <Text style={[styles.end, on && styles.endOn]} numberOfLines={1}>
          {label}
        </Text>
        {track}
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  box: {
    borderRadius: radius.pill,
    backgroundColor: theme.surface,
    borderWidth: 1,
    borderColor: theme.border,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 10,
  },
  pressed: { opacity: 0.85 },
  track: {
    width: TRACK_W,
    height: TRACK_H,
    borderRadius: radius.pill,
    backgroundColor: mix(theme.textDim, 0.45),
    justifyContent: 'center',
  },
  trackOn: { backgroundColor: theme.live },
  thumb: {
    width: THUMB,
    height: THUMB,
    borderRadius: radius.pill,
    backgroundColor: '#ffffff',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowRadius: 2,
    shadowOpacity: 0.35,
    elevation: 2,
  },
  labelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    width: '100%',
    gap: 6,
  },
  end: { color: theme.textDim, fontSize: 13, fontWeight: '700', flexShrink: 1 },
  endOn: { color: theme.text },
});
