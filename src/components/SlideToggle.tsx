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
  /** On/off switch: a caption above the track. */
  label?: string;
  /** Two-ended toggle: labels either side of the track; the thumb sits at the chosen end. */
  ends?: [string, string];
  style?: StyleProp<ViewStyle>;
};

/**
 * A sliding toggle, the same widget for every state control on the basketball
 * bar so they all read as toggles: an iPhone-style switch (green fill, white
 * thumb when the thumb is on the right). On/off switches put the label on the
 * left and the switch on the right; two-ended ones (Full/Half,
 * Offense/Defense) flank it with both labels and brighten the chosen one.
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
        <View style={styles.labelRow}>
          <Text style={[styles.end, on && styles.endOn]} numberOfLines={1}>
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
  endsRow: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  end: { color: theme.textDim, fontSize: 13, fontWeight: '700', flexShrink: 1 },
  endOn: { color: theme.text },
});
