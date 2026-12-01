import React, { useEffect } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  type SharedValue,
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';
import * as Haptics from 'expo-haptics';
import { theme, contrastText, rgba } from '../lib/theme';
import { badgeLabel, type Card, type Player } from '../lib/types';

export const DISC_R = 30;
/** Extra touch radius (field units) around the disc, for a generous tap area. */
const TAP_PAD = 22;
/** Min spacing (field units) between recorded points on the drag trail. */
const SAMPLE_DIST = 16;

type Props = {
  player: Player;
  color: string;
  /** Horizontal field scale (positions). */
  scaleX: number;
  /** Vertical field scale (positions). */
  scaleY: number;
  /** Mean of the two — keeps the disc itself round. */
  discScale: number;
  scratched: boolean;
  queued: boolean;
  /** Booking to flag on the disc, if any (soccer). */
  card?: Card;
  /** Foul/penalty count to flag on the disc (basketball / lacrosse). */
  fouls?: number;
  /** Whether that count has fouled/penalized the player out (red badge). */
  fouledOut?: boolean;
  /** True when this player is on the ball. */
  hasBall: boolean;
  /** Board lock: no dragging (taps still work). */
  locked?: boolean;
  /** The opponent marker glued to this player, and the hoop they attack. */
  link?: { index: number; rimX: number; rimY: number } | null;
  /** The hoop this player attacks (where a glued defender stands toward). */
  rim?: { x: number; y: number };
  /** Live positions of glued markers while a drag is in flight (UI thread). */
  oppLive?: SharedValue<Record<number, { x: number; y: number }>>;
  /** Hold the disc still: glue their defender for as long as the finger stays
   *  down. Returns the glued marker's index (or -1) so the drag can use it
   *  immediately, without waiting for a re-render. */
  onHold?: (id: string) => number;
  /** Finger lifted after a hold (with or without a drag): the glue releases. */
  onRelease?: (id: string) => void;
  /** Committed on release for the glued marker, in field coordinates. */
  onLinkedMove?: (index: number, x: number, y: number) => void;
  /** Committed once, on release, in field coordinates. */
  onMove: (id: string, x: number, y: number) => void;
  /** Called on release with the drag's start, end, and sampled path. */
  onDragEnd: (
    id: string,
    origin: { x: number; y: number },
    to: { x: number; y: number },
    carriedBall: boolean,
    points: { x: number; y: number }[]
  ) => void;
  /** Double tap: take the ball, or receive a pass from the current holder. */
  onDoubleTap: (id: string) => void;
  /** Single tap: open the player action sheet (subs, badge, scratch). */
  onTap: (id: string) => void;
};

function PlayerDiscBase({
  player,
  color,
  scaleX,
  scaleY,
  discScale,
  scratched,
  queued,
  card,
  fouls,
  fouledOut,
  hasBall,
  locked = false,
  link = null,
  rim,
  oppLive,
  onHold,
  onRelease,
  onLinkedMove,
  onMove,
  onDragEnd,
  onDoubleTap,
  onTap,
}: Props) {
  const x = useSharedValue(player.x);
  const y = useSharedValue(player.y);
  const pressed = useSharedValue(0);
  const ring = useSharedValue(0);
  // Drag origin, captured on start so the trail knows where the run began.
  const originX = useSharedValue(player.x);
  const originY = useSharedValue(player.y);
  // Sampled drag path (flattened x,y,x,y…) for a curved trail.
  const pts = useSharedValue<number[]>([]);
  // The glued defender (index, -1 for none) and the hoop, mirrored into shared
  // values so the drag worklets always read the current link, even one set by
  // a hold at the start of this very drag.
  const linkIdx = useSharedValue(link ? link.index : -1);
  // Whether a drag is in flight, so the long press ending (it ends the moment
  // the finger travels a few points — i.e. when the drag begins) doesn't
  // release the glue; the drag's own end does that.
  const dragging = useSharedValue(false);
  const rimX = useSharedValue(rim?.x ?? link?.rimX ?? 0);
  const rimY = useSharedValue(rim?.y ?? link?.rimY ?? 0);
  useEffect(() => {
    linkIdx.value = link ? link.index : -1;
  }, [link, linkIdx]);
  useEffect(() => {
    rimX.value = rim?.x ?? link?.rimX ?? 0;
    rimY.value = rim?.y ?? link?.rimY ?? 0;
  }, [rim, link, rimX, rimY]);

  // Snap to the stored position instantly. A spring here overshot on Reset —
  // players slingshot past their slots before settling — which read as a bug.
  useEffect(() => {
    x.value = player.x;
    y.value = player.y;
  }, [player.x, player.y, x, y]);

  // The possession ring breathes slowly: readable at a glance, not loud.
  useEffect(() => {
    ring.value = hasBall
      ? withRepeat(withTiming(1, { duration: 900 }), -1, true)
      : withTiming(0, { duration: 200 });
  }, [hasBall, ring]);

  const buzz = () => {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
  };

  const ball = (pid: string) => {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    onDoubleTap(pid);
  };

  const hold = (pid: string) => {
    // Glue first, synchronously into the shared value the drag reads, so a
    // drag that starts the instant after the flash already carries the man.
    const idx = onHold ? onHold(pid) : -1;
    linkIdx.value = typeof idx === 'number' ? idx : -1;
    if (linkIdx.value >= 0) void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
  };

  const release = (pid: string) => {
    linkIdx.value = -1;
    onRelease?.(pid);
  };

  /** Where the glued defender stands for a man at (mx, my): a step on the
   *  hoop side. Same rule as the store's man defense, as a worklet. */
  const defenderFor = (mx: number, my: number) => {
    'worklet';
    const dx = rimX.value - mx;
    const dy = rimY.value - my;
    const d = Math.sqrt(dx * dx + dy * dy) || 1;
    const step = Math.min(46, d * 0.5);
    return { x: mx + (dx / d) * step, y: my + (dy / d) * step };
  };

  /*
   * Gesture model, matching the original app:
   *   drag       — move the player (activates the moment the finger travels,
   *                so no hold needed — that was the "had to try several times")
   *   double tap — give the ball, or play a pass to them
   *   single tap — open the action sheet (subs, cards)
   *
   * Pan activates on movement (minDistance), so a still finger is always a tap
   * and the two never fight. The trail records the path the finger took.
   */
  const pan = Gesture.Pan()
    .minDistance(10)
    .enabled(!locked)
    .onStart(() => {
      dragging.value = true;
      originX.value = x.value;
      originY.value = y.value;
      pts.value = [x.value, y.value];
      pressed.value = withTiming(1, { duration: 120 });
      runOnJS(buzz)();
    })
    .onChange((e) => {
      // Absolute from the origin so the disc never lags the finger.
      x.value = originX.value + e.translationX / scaleX;
      y.value = originY.value + e.translationY / scaleY;
      const arr = pts.value;
      const dx = x.value - arr[arr.length - 2];
      const dy = y.value - arr[arr.length - 1];
      if (dx * dx + dy * dy >= SAMPLE_DIST * SAMPLE_DIST) {
        pts.value = [...arr, x.value, y.value];
      }
      // A glued defender rides along, re-formed on the hoop side each frame.
      if (linkIdx.value >= 0 && oppLive) {
        oppLive.value = { ...oppLive.value, [linkIdx.value]: defenderFor(x.value, y.value) };
      }
    })
    .onTouchesUp(() => {
      // The finger is up: the glue ends with the touch, drag or no drag.
      // (The state callbacks below still see linkIdx for their commit.)
      if (linkIdx.value >= 0) runOnJS(release)(player.id);
    })
    .onEnd(() => {
      pressed.value = withTiming(0, { duration: 160 });
      const flat = [...pts.value, x.value, y.value];
      const pairs: { x: number; y: number }[] = [];
      for (let i = 0; i < flat.length; i += 2) {
        pairs.push({ x: flat[i], y: flat[i + 1] });
      }
      runOnJS(onMove)(player.id, x.value, y.value);
      if (linkIdx.value >= 0 && onLinkedMove) {
        const d = defenderFor(x.value, y.value);
        runOnJS(onLinkedMove)(linkIdx.value, d.x, d.y);
      }
      dragging.value = false;
      runOnJS(onDragEnd)(
        player.id,
        { x: originX.value, y: originY.value },
        { x: x.value, y: y.value },
        hasBall,
        pairs
      );
    });

  // A forgiving double tap: a wider gap between taps (so a slightly slow tap
  // still counts) and some tolerance for the finger landing a bit off.
  const doubleTap = Gesture.Tap()
    .numberOfTaps(2)
    .maxDelay(320)
    .maxDistance(40)
    .onEnd((_e, success) => {
      if (success) runOnJS(ball)(player.id);
    });

  const singleTap = Gesture.Tap()
    .numberOfTaps(1)
    .onEnd((_e, success) => {
      if (success) runOnJS(onTap)(player.id);
    });

  // Hold still for a beat: glue / release the defender. Runs alongside the
  // drag so the same touch can hold, then drag the pair away together.
  const longPress = Gesture.LongPress()
    .minDuration(600) // past a tap's 500ms, so the two never collide
    .maxDistance(12)
    .enabled(!!onHold)
    .onStart(() => {
      runOnJS(hold)(player.id);
    });
  // No release here: the long press ends the moment the finger travels
  // (that's the drag starting). The pan's touch-up handles every release.

  const gesture = Gesture.Simultaneous(
    Gesture.Race(pan, Gesture.Exclusive(doubleTap, singleTap)),
    longPress
  );

  // Touch target is bigger than the disc: a transparent padded box carries the
  // gesture so the circle is easy to hit. Declared before the worklet below —
  // Reanimated captures a worklet's closure at its definition site, so a value
  // it reads must be initialised first or it throws when the disc mounts.
  const discSize = DISC_R * 2 * discScale;
  const touchSize = (DISC_R + TAP_PAD) * 2 * discScale;
  const touchR = touchSize / 2;

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [
      { translateX: x.value * scaleX - touchR },
      { translateY: y.value * scaleY - touchR },
      { scale: 1 + pressed.value * 0.12 },
    ],
    zIndex: pressed.value > 0 ? 20 : 10,
  }));

  // Bright and always visible while they hold the ball (never fades to 0).
  const ringStyle = useAnimatedStyle(() => ({
    opacity: hasBall ? 0.6 + ring.value * 0.4 : 0,
    transform: [{ scale: 1 + ring.value * 0.1 }],
  }));

  // A big yellow halo, distinctly larger than the disc.
  const haloSize = discSize * 1.5;

  const label = badgeLabel(player);
  // An emoji badge is drawn big and bare — no coloured disc behind it. The
  // possession ring still appears (it's a sibling) when they have the ball.
  const isEmoji = !!player.emoji;

  return (
    <GestureDetector gesture={gesture}>
      <Animated.View
        style={[styles.wrap, { width: touchSize, height: touchSize }, animatedStyle]}
      >
        <View style={{ width: discSize, height: discSize }}>
          {/* Possession halo — big, bright yellow, unmistakable. */}
          <Animated.View
            pointerEvents="none"
            style={[
              styles.ring,
              {
                width: haloSize,
                height: haloSize,
                left: (discSize - haloSize) / 2,
                top: (discSize - haloSize) / 2,
                borderRadius: haloSize / 2,
                borderWidth: Math.max(3, 5 * discScale),
                borderColor: theme.ball,
              },
              ringStyle,
            ]}
          />
          {isEmoji ? (
            <View pointerEvents="none" style={styles.emojiWrap}>
              <Text
                style={[
                  styles.emoji,
                  {
                    // Sized to the disc so the glyph stays inside the tap box.
                    fontSize: Math.round(discSize * 0.9),
                    opacity: scratched ? 0.45 : 1,
                  },
                ]}
              >
                {player.emoji}
              </Text>
            </View>
          ) : (
            <View
              style={[
                styles.disc,
                {
                  borderRadius: discSize / 2,
                  backgroundColor: scratched ? theme.surfaceAlt : color,
                  borderColor: queued ? theme.subMark : rgba('#000000', 0.35),
                  borderWidth: queued ? 2.5 : 1.5,
                  opacity: scratched ? 0.45 : 1,
                },
              ]}
            >
              <Text
                numberOfLines={1}
                style={[
                  styles.label,
                  {
                    color: scratched ? theme.textDim : contrastText(color),
                    fontSize: Math.max(11, 17 * discScale),
                  },
                ]}
              >
                {label}
              </Text>
            </View>
          )}

          {/* A queued sub still needs a hint when there's no disc to tint. */}
          {isEmoji && queued && (
            <View pointerEvents="none" style={styles.queuedDot} />
          )}

          {/* Booking flag, clipped to the top-right of the disc. */}
          {card && (
            <View
              pointerEvents="none"
              style={[
                styles.card,
                {
                  width: Math.max(7, 9 * discScale),
                  height: Math.max(10, 13 * discScale),
                  backgroundColor: card === 'red' ? theme.danger : theme.ball,
                },
              ]}
            />
          )}

          {/* Foul / penalty count — red once the player is out. */}
          {fouls != null && fouls > 0 && (
            <View
              pointerEvents="none"
              style={[
                styles.foul,
                { backgroundColor: fouledOut ? theme.danger : theme.surfaceAlt },
              ]}
            >
              <Text style={styles.foulText}>{fouls}</Text>
            </View>
          )}
        </View>
      </Animated.View>
    </GestureDetector>
  );
}

const styles = StyleSheet.create({
  wrap: {
    position: 'absolute',
    left: 0,
    top: 0,
    alignItems: 'center',
    justifyContent: 'center',
  },
  ring: { position: 'absolute' },
  disc: {
    ...StyleSheet.absoluteFill,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowRadius: 4,
    shadowOpacity: 0.4,
    elevation: 4,
  },
  label: {
    fontWeight: '700',
    letterSpacing: 0.3,
  },
  emojiWrap: {
    ...StyleSheet.absoluteFill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emoji: {
    textAlign: 'center',
    // A soft shadow keeps the glyph legible over the bright pitch.
    textShadowColor: 'rgba(0,0,0,0.55)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 3,
  },
  queuedDot: {
    position: 'absolute',
    bottom: -1,
    left: -1,
    width: 12,
    height: 12,
    borderRadius: 6,
    backgroundColor: theme.subMark,
    borderWidth: 1.5,
    borderColor: 'rgba(0,0,0,0.4)',
  },
  card: {
    position: 'absolute',
    top: -3,
    right: -3,
    borderRadius: 2,
    borderWidth: 1,
    borderColor: 'rgba(0,0,0,0.4)',
  },
  foul: {
    position: 'absolute',
    top: -5,
    right: -5,
    minWidth: 16,
    height: 16,
    paddingHorizontal: 3,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: 'rgba(0,0,0,0.45)',
  },
  foulText: { color: '#ffffff', fontWeight: '800', fontSize: 10 },
});

export const PlayerDisc = React.memo(PlayerDiscBase);
