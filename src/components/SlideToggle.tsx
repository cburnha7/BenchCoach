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

const TRACK_W = 38;
const TRACK_H = 20;
const THUMB = 14;
const PAD = 3;

type Props = {
  /** Thumb on the right: "on" for a switch, the right-hand end for `ends`. */
  on: boolean;
  onToggle: () => void;
  /** On/off switch: a caption above the track. */
  label?: string;
  /** Two-ended toggle: labels either side of the track; the thumb sits at the chosen end. */
  ends?: [string, string];
  style?: StyleProp<ViewStyle>;
};

/**
 * A sliding toggle, the same widget for every state control on the basketball
 * bar so they all read as toggles: a small track with a thumb that slides and
 * lights green. On/off switches stack the label over the track; two-ended
 * ones (Full/Half, Offense/Defense) flank it with both labels and brighten
 * the chosen one.
 */
export function SlideToggle({ on, onToggle, label, ends, style }: Props) {
  const x = useRef(new Animated.Value(on ? 1 : 0)).current;
  useEffect(() => {
    Animated.timing(x, { toValue: on ? 1 : 0, duration: 160, useNativeDriver: true }).start();
  }, [on, x]);
  const translateX = x.interpolate({
    inputRange: [0, 1],
    outputRange: [PAD, TRACK_W - THUMB - PAD],
  });
  // A two-ended toggle is always "set", so its thumb is always lit.
  const lit = !!ends || on;

  const track = (
    <View style={[styles.track, lit && styles.trackOn]}>
      <Animated.View style={[styles.thumb, lit && styles.thumbOn, { transform: [{ translateX }] }]} />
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
      {ends ? (
        <View style={styles.endsRow}>
          <Text style={[styles.end, !on && styles.endOn]} numberOfLines={1}>
            {ends[0]}
          </Text>
          {track}
          <Text style={[styles.end, on && styles.endOn]} numberOfLines={1}>
            {ends[1]}
          </Text>
        </View>
      ) : (
        <View style={styles.stack}>
          <Text style={[styles.cap, on && styles.capOn]} numberOfLines={1}>
            {label}
          </Text>
          {track}
        </View>
      )}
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
    paddingHorizontal: 6,
  },
  pressed: { opacity: 0.85 },
  track: {
    width: TRACK_W,
    height: TRACK_H,
    borderRadius: radius.pill,
    backgroundColor: theme.control,
    borderWidth: 1,
    borderColor: theme.controlBorder,
    justifyContent: 'center',
  },
  trackOn: { backgroundColor: mix(theme.live, 0.3), borderColor: mix(theme.live, 0.5) },
  thumb: {
    width: THUMB,
    height: THUMB,
    borderRadius: radius.pill,
    backgroundColor: theme.textDim,
  },
  thumbOn: { backgroundColor: theme.live },
  stack: { alignItems: 'center', gap: 3 },
  cap: {
    color: theme.textDim,
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.6,
    textTransform: 'uppercase',
  },
  capOn: { color: theme.text },
  endsRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  end: { color: theme.textDim, fontSize: 13, fontWeight: '700' },
  endOn: { color: theme.text },
});
