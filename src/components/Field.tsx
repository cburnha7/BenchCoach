import React, { useCallback, useRef, useState } from 'react';
import {
  Alert,
  Pressable,
  StyleSheet,
  Text,
  View,
  type LayoutChangeEvent,
} from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  runOnJS,
  useSharedValue,
} from 'react-native-reanimated';
import * as Haptics from 'expo-haptics';
import { Pitch } from './Pitch';
import { PlayerDisc, DISC_R } from './PlayerDisc';
import { OpponentMarker } from './OpponentMarker';
import { TacticsLayer } from './TacticsLayer';
import {
  layoutFor,
  ourSlots,
  ourLabels,
  oppLabels,
  hoopsFor,
  sportConfig,
} from '../lib/sports';
import { COURT_W, COURT_H, bballRimFor } from '../lib/basketball';
import { useMatch } from '../store/useMatch';
import { firstName, FOUL_OUT, isFouledOutLax } from '../lib/types';
import { radius, rgba } from '../lib/theme';

/** A drag shorter than this is a nudge, not a run worth drawing. */
const TRAIL_MIN_DISTANCE = 45;
/** Min spacing (field units) between sampled points on a freehand drawing. */
const DRAW_SAMPLE = 14;
/** How close a drop must land to another player to offer a position swap. */
const SWAP_RADIUS = 46;

/**
 * How far the pitch may stretch away from its true 600:840 proportions.
 *
 * Uniform scaling letterboxes badly on shorter phones — an iPhone SE wastes
 * about 70pt of width, which is field the coach could be using. Letting the
 * pitch fill both axes recovers all of it. The penalty areas and centre circle
 * distort slightly as a result; at this cap it reads as a wide pitch rather
 * than a broken one, and nothing about the app depends on true proportions.
 */
const MAX_STRETCH = 1.26;

/** How far the corner bubbles sit in from the court's edge: clear of the
 *  boundary line, so they read as "on the floor" rather than "on the frame". */
const CORNER_INSET = 20;

type Props = {
  color: string;
  trailsOn: boolean;
  onPlayerAction: (id: string) => void;
  /** Tapping an open starter slot, in field coordinates. */
  onEmptySlot: (x: number, y: number) => void;
  /**
   * Nodes pinned to the court's top-left and bottom-left. When the stage
   * leaves a wide enough gutter beside it (a tall full court on a tablet)
   * they sit in the gutter; otherwise they sit on the court itself. The
   * top-left one is informational: it's drawn UNDER the discs and ignores
   * touches, so players can sit right on top of it. The bottom-left one is
   * a button and stays above everything.
   */
  corners?: { topLeft?: React.ReactNode; bottomLeft?: React.ReactNode };
  /** Board lock: nobody drags (players or opponent markers); taps still work. */
  locked?: boolean;
};

export function Field({ color, trailsOn, onPlayerAction, onEmptySlot, corners, locked = false }: Props) {
  const match = useMatch((s) => s.match);
  const movePlayer = useMatch((s) => s.movePlayer);
  const moveOpponent = useMatch((s) => s.moveOpponent);
  const linkMan = useMatch((s) => s.linkMan);
  const releaseMan = useMatch((s) => s.releaseMan);
  // Live positions of glued defenders while a player drag is in flight —
  // written on the UI thread by the disc, read by the marker's style.
  const oppLive = useSharedValue<Record<number, { x: number; y: number }>>({});
  const tapForBall = useMatch((s) => s.tapForBall);
  const tapOpponentBall = useMatch((s) => s.tapOpponentBall);
  const addGhost = useMatch((s) => s.addGhost);
  const addDrawing = useMatch((s) => s.addDrawing);
  const toggleShot = useMatch((s) => s.toggleShot);
  const swapPositions = useMatch((s) => s.swapPositions);

  const registerShot = (x: number, y: number) => {
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    toggleShot(x, y);
  };

  const [box, setBox] = useState({ width: 0, height: 0 });
  // Sampled freehand-draw path (flattened x,y,x,y…) in field coordinates.
  const drawPts = useSharedValue<number[]>([]);
  // Swap-detection radius squared (field units), kept in sync with the disc
  // size so it shrinks along with the discs instead of staying a fixed 46.
  const swapR2Ref = useRef(SWAP_RADIUS * SWAP_RADIUS);

  const onLayout = useCallback((e: LayoutChangeEvent) => {
    const { width, height } = e.nativeEvent.layout;
    setBox({ width, height });
  }, []);

  const handleDragEnd = useCallback(
    (
      id: string,
      origin: { x: number; y: number },
      to: { x: number; y: number },
      carriedBall: boolean,
      points: { x: number; y: number }[]
    ) => {
      // Dropped onto another of our on-field players? Offer to swap spots.
      // Only players actually shown on this diagram (the zone cap) are targets,
      // and the radius tracks the current disc size.
      const m = useMatch.getState().match;
      if (m) {
        const capSlots = ourSlots(m.sport, m.size, m.courtMode, m.side, m.formationIdx, m.customSets);
        const cap = capSlots.length || m.roster.length;
        const shownIds = new Set(
          m.roster.filter((p) => p.onField).slice(0, cap).map((p) => p.id)
        );
        let target: (typeof m.roster)[number] | null = null;
        let best = swapR2Ref.current;
        for (const p of m.roster) {
          if (p.id === id || !shownIds.has(p.id) || m.scratched.includes(p.id)) continue;
          const d2 = (p.x - to.x) ** 2 + (p.y - to.y) ** 2;
          if (d2 < best) {
            best = d2;
            target = p;
          }
        }
        if (target) {
          const me = m.roster.find((p) => p.id === id);
          const t = target;
          Alert.alert(
            'Swap positions?',
            `${firstName(me?.name ?? '')} ↔ ${firstName(t.name)}`,
            [
              { text: 'No', style: 'cancel' },
              { text: 'Swap', onPress: () => swapPositions(id, t.id) },
            ]
          );
        }
      }

      if (!trailsOn) return;
      const dist = Math.hypot(to.x - origin.x, to.y - origin.y);
      if (dist < TRAIL_MIN_DISTANCE) return;
      const player = useMatch.getState().match?.roster.find((p) => p.id === id);
      addGhost(
        player ? firstName(player.name) : '',
        origin,
        to,
        carriedBall,
        false,
        points
      );
    },
    [trailsOn, addGhost, swapPositions]
  );

  const handleOppDragEnd = useCallback(
    (
      index: number,
      origin: { x: number; y: number },
      to: { x: number; y: number },
      points: { x: number; y: number }[]
    ) => {
      if (!trailsOn) return;
      const dist = Math.hypot(to.x - origin.x, to.y - origin.y);
      if (dist < TRAIL_MIN_DISTANCE) return;
      // Carry (orange) when this opponent has the ball; otherwise a plain run.
      const holder = useMatch.getState().match?.opponent.holder;
      addGhost('', origin, to, holder === index, true, points);
    },
    [trailsOn, addGhost]
  );

  if (!match) return <View style={styles.fill} onLayout={onLayout} />;

  const layout = layoutFor(match.sport, match.courtMode);
  const FW = layout.w;
  const FH = layout.h;
  const isHoops = match.sport === 'basketball';
  const isLax = match.sport === 'lacrosse';

  // Soccer stretches to fill the screen (distortion capped at MAX_STRETCH);
  // basketball scales uniformly to true court proportions and letterboxes.
  let scaleX = box.width / FW;
  let scaleY = box.height / FH;
  if (scaleX > 0 && scaleY > 0) {
    if (layout.fit === 'contain') {
      const s = Math.min(scaleX, scaleY);
      scaleX = s;
      scaleY = s;
    } else {
      if (scaleX / scaleY > MAX_STRETCH) scaleX = scaleY * MAX_STRETCH;
      if (scaleY / scaleX > MAX_STRETCH) scaleY = scaleX * MAX_STRETCH;
    }
  }

  const ready = scaleX > 0 && scaleY > 0;
  // Clamp against the measured box so sub-pixel rounding can never push the
  // surface under the controls below it. The stage is centred by styles.fill.
  const stageW = Math.min(FW * scaleX, box.width);
  const stageH = Math.min(FH * scaleY, box.height);

  /**
   * Discs stay circular whatever the pitch does — a squashed player disc looks
   * like a bug, while a slightly wide penalty box does not. Their positions
   * follow the stretched axes; only their size uses the mean. Basketball sizes
   * discs off the FULL-court fit so they read the same in half court (which is
   * zoomed in more) as they do in full.
   */
  // Shrink discs as the roster grows so a full field (11v11, 10v10) doesn't
  // crowd; lacrosse reads a touch smaller again.
  const density = Math.min(1, 7 / match.size);
  const discScale = isHoops
    ? Math.min(box.width / COURT_W, box.height / COURT_H)
    : ((scaleX + scaleY) / 2) * density * (isLax ? 0.85 : 1);

  // Keep the swap-detection radius proportional to the (possibly shrunk) discs,
  // so dragging near a small disc doesn't over-eagerly offer a swap.
  const posScale = (scaleX + scaleY) / 2;
  const discShrink = posScale > 0 ? discScale / posScale : 1;
  swapR2Ref.current = (SWAP_RADIUS * discShrink) ** 2;

  const queuedIds = new Set(match.queue.flatMap((q) => [q.out, q.in]));
  // Glued defenders: which markers are linked to a player, and the hoop our
  // offense attacks (the side a defender stands on).
  const linkedMarkers = new Set(Object.values(match.manLinks ?? {}));
  const rim = isHoops ? bballRimFor(match.courtMode, false) : { x: 0, y: 0 };

  // Empty starter slots: claim the nearest formation slot for each on-field
  // player, then mark whatever is left as an open spot. Robust to dragging —
  // a moved player still holds the slot closest to where they ended up.
  const slots = ourSlots(
    match.sport,
    match.size,
    match.courtMode,
    match.side,
    match.formationIdx,
    match.customSets
  );
  const labels = ourLabels(
    match.sport,
    match.size,
    match.courtMode,
    match.side,
    match.formationIdx,
    match.customSets
  );
  const opponentLabels = oppLabels(
    match.sport,
    match.size,
    match.courtMode,
    match.side,
    match.opponent.formationIdx,
    match.customSets
  );
  // A view can show fewer than everyone on the field: a 10v10 lacrosse zone
  // only shows the six on-side players. The formation's slot count is the cap;
  // the rest still count for minutes, they're just off this diagram.
  const onFieldAll = match.roster.filter((p) => p.onField);
  const onFieldPlayers =
    slots.length > 0 ? onFieldAll.slice(0, slots.length) : onFieldAll;
  const claimed = new Set<number>();
  onFieldPlayers.forEach((p) => {
    let best = -1;
    let bestD = Infinity;
    slots.forEach((s, i) => {
      if (claimed.has(i)) return;
      const d = (s.x - p.x) ** 2 + (s.y - p.y) ** 2;
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    });
    if (best >= 0) claimed.add(best);
  });
  const emptySlots = slots
    .map((s, i) => ({ s, i }))
    .filter(({ i }) => !claimed.has(i));
  // Red cards drop the effective team size: those spots are man-down holes you
  // can't fill. The rest are open spots you can tap to bring a player on.
  const redCount = match.roster.filter((p) => match.cards[p.id] === 'red').length;
  const fillable = Math.max(0, slots.length - redCount - onFieldPlayers.length);

  // Freehand doodling on empty space — always available, independent of the
  // tracer. Sits under the discs, so a drag that starts on a player still
  // moves the player. Cleared by Reset / clearBoard.
  const drawPan = Gesture.Pan()
    .minDistance(6)
    .onStart((e) => {
      drawPts.value = [e.x / scaleX, e.y / scaleY];
    })
    .onChange((e) => {
      const fx = e.x / scaleX;
      const fy = e.y / scaleY;
      const arr = drawPts.value;
      const dx = fx - arr[arr.length - 2];
      const dy = fy - arr[arr.length - 1];
      if (dx * dx + dy * dy >= DRAW_SAMPLE * DRAW_SAMPLE) {
        drawPts.value = [...arr, fx, fy];
      }
    })
    .onEnd((e) => {
      const flat = [...drawPts.value, e.x / scaleX, e.y / scaleY];
      if (flat.length < 6) return; // need a real stroke, not a nudge
      const pairs: { x: number; y: number }[] = [];
      for (let i = 0; i < flat.length; i += 2) {
        pairs.push({ x: flat[i], y: flat[i + 1] });
      }
      runOnJS(addDrawing)(pairs);
    });

  // Double-tap near a goal/rim to drop a shot marker there. Works for any
  // layout — soccer goals, both full-court rims, or the single half-court rim.
  const hoops = hoopsFor(match.sport, match.courtMode);
  const SHOT_R = 130;
  const goalTap = Gesture.Tap()
    .numberOfTaps(2)
    .maxDelay(320)
    .onEnd((e, success) => {
      if (!success) return;
      const fx = e.x / scaleX;
      const fy = e.y / scaleY;
      for (let i = 0; i < hoops.length; i++) {
        const dx = fx - hoops[i].x;
        const dy = fy - hoops[i].y;
        if (dx * dx + dy * dy < SHOT_R * SHOT_R) {
          runOnJS(registerShot)(hoops[i].x, hoops[i].y);
          return;
        }
      }
    });

  const boardGesture = Gesture.Race(goalTap, drawPan);

  return (
    <View style={styles.fill} onLayout={onLayout}>
      {ready && (
        <View style={[styles.stage, { width: stageW, height: stageH }]}>
          <View style={styles.clip}>
            <Pitch width={stageW} height={stageH} surface={layout.surface} />
          </View>
          <View pointerEvents="none" style={styles.rim} />

          {/* Background corner (the bench bubble): under the discs, no touches.
              Only when it sits on the court; in a gutter it's placed below. */}
          {corners?.topLeft && (box.width - stageW) / 2 < 110 && (
            <View pointerEvents="none" style={styles.cornerBack}>
              {corners.topLeft}
            </View>
          )}

          {/* Draw layer: captures freehand strokes on empty space, below the
              discs so players keep their own drags. */}
          <GestureDetector gesture={boardGesture}>
            <Animated.View style={StyleSheet.absoluteFill} />
          </GestureDetector>

          <TacticsLayer
            arrows={match.arrows}
            ghosts={match.ghosts}
            drawings={match.drawings}
            shots={match.shots}
            width={stageW}
            height={stageH}
            scaleX={scaleX}
            scaleY={scaleY}
          />

          {/* Open starter slots. The first `fillable` are tap-to-fill; any
              beyond that are man-down holes (a red card) you can't fill. */}
          {emptySlots.map(({ s, i }, idx) => {
            const canFill = idx < fillable;
            return (
              <EmptySlot
                key={`slot-${i}`}
                x={s.x}
                y={s.y}
                label={labels[i]}
                scaleX={scaleX}
                scaleY={scaleY}
                discScale={discScale}
                fillable={canFill}
                onPress={canFill ? () => onEmptySlot(s.x, s.y) : undefined}
              />
            );
          })}

          {match.opponent.on &&
            match.opponent.pos?.map((p, i) => (
              <OpponentMarker
                key={`opp-${i}`}
                index={i}
                x={p.x}
                y={p.y}
                label={opponentLabels[i] ?? '·'}
                scaleX={scaleX}
                scaleY={scaleY}
                markerScale={discScale}
                hasBall={match.opponent.holder === i}
                locked={locked}
                live={oppLive}
                linked={linkedMarkers.has(i)}
                flash={match.linkFlash?.index === i ? match.linkFlash.n : 0}
                onMove={moveOpponent}
                onDoubleTap={tapOpponentBall}
                onDragEnd={handleOppDragEnd}
              />
            ))}

          {/* Only on-field players are drawn — the bench lives in the sub sheet. */}
          {onFieldPlayers.map((p) => (
            <PlayerDisc
              key={p.id}
              player={p}
              locked={locked}
              link={
                isHoops && match.side === 'offense' && match.manLinks?.[p.id] != null
                  ? { index: match.manLinks[p.id], rimX: rim.x, rimY: rim.y }
                  : null
              }
              rim={isHoops ? rim : undefined}
              oppLive={oppLive}
              onHold={isHoops && match.side === 'offense' ? linkMan : undefined}
              onRelease={isHoops ? releaseMan : undefined}
              onLinkedMove={moveOpponent}
              color={color}
              scaleX={scaleX}
              scaleY={scaleY}
              discScale={discScale}
              scratched={match.scratched.includes(p.id)}
              card={isHoops || isLax ? undefined : match.cards[p.id]}
              fouls={
                isHoops
                  ? match.fouls[p.id] ?? 0
                  : isLax
                    ? match.penalties[p.id]?.length ?? 0
                    : undefined
              }
              fouledOut={
                isHoops
                  ? (match.fouls[p.id] ?? 0) >= FOUL_OUT
                  : isLax
                    ? isFouledOutLax(match.penalties[p.id])
                    : false
              }
              queued={queuedIds.has(p.id)}
              hasBall={match.holder === p.id}
              onMove={movePlayer}
              onDragEnd={handleDragEnd}
              onDoubleTap={tapForBall}
              onTap={onPlayerAction}
            />
          ))}

          {/* Ball at the goal end of each shot line. Drawn last, so the line
              runs into the ball's centre but sits behind it. */}
          {match.shots.map((s) => {
            const size = Math.round(40 * discScale);
            const ball = sportConfig(match.sport).ballEmoji;
            return (
              <View
                key={s.id}
                pointerEvents="none"
                style={{
                  position: 'absolute',
                  left: 0,
                  top: 0,
                  width: size,
                  height: size,
                  alignItems: 'center',
                  justifyContent: 'center',
                  transform: [
                    { translateX: s.x * scaleX - size / 2 },
                    { translateY: s.y * scaleY - size / 2 },
                  ],
                }}
              >
                <Text style={{ fontSize: Math.round(size * 0.92) }}>{ball}</Text>
              </View>
            );
          })}
        </View>
      )}

      {/* Corner overlays (rotation bench / coming-off bubbles). The stage is
          centred in this box, so its offsets are known; a gutter of 110+ pt
          beside a tall court takes them, else they go on the court. */}
      {ready && corners && (corners.topLeft || corners.bottomLeft) && (() => {
        const gutter = (box.width - stageW) / 2;
        const stageTop = (box.height - stageH) / 2;
        const inGutter = gutter >= 110;
        const frame = inGutter
          ? { left: 0, width: gutter - 8, top: stageTop, height: stageH }
          : { left: gutter + CORNER_INSET, width: stageW * 0.45, top: stageTop + CORNER_INSET, height: stageH - CORNER_INSET * 2 };
        return (
          <View pointerEvents="box-none" style={[styles.corners, frame]}>
            {/* On the court the top-left node is already drawn under the
                discs; in the gutter nothing overlaps, so draw it here. */}
            <View pointerEvents="none">{inGutter ? corners.topLeft : null}</View>
            <View pointerEvents="box-none">{corners.bottomLeft}</View>
          </View>
        );
      })()}
    </View>
  );
}

/**
 * A dashed ghost disc marking an unfilled starter position. Fillable slots tap
 * to bring a player on; a man-down hole (from a red card) is red and inert —
 * you play short until you drag another player over to cover it.
 */
function EmptySlot({
  x,
  y,
  label,
  scaleX,
  scaleY,
  discScale,
  fillable,
  onPress,
}: {
  x: number;
  y: number;
  label: string;
  scaleX: number;
  scaleY: number;
  discScale: number;
  fillable: boolean;
  onPress?: () => void;
}) {
  // Touch target matches a player disc's padded box so it's easy to hit.
  const size = (DISC_R + 14) * 2 * discScale;
  const half = size / 2;
  const inner = DISC_R * 2 * discScale;
  return (
    <Pressable
      onPress={onPress}
      disabled={!fillable}
      style={({ pressed }) => [
        styles.slotTouch,
        {
          width: size,
          height: size,
          transform: [
            { translateX: x * scaleX - half },
            { translateY: y * scaleY - half },
          ],
          opacity: pressed && fillable ? 0.6 : 1,
        },
      ]}
    >
      <View
        style={[
          styles.slot,
          !fillable && styles.slotDown,
          { width: inner, height: inner, borderRadius: inner / 2 },
        ]}
      >
        <Text
          style={[
            styles.slotText,
            !fillable && styles.slotTextDown,
            { fontSize: Math.max(9, 12 * discScale) },
          ]}
        >
          {label}
        </Text>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  corners: { position: 'absolute', justifyContent: 'space-between', alignItems: 'flex-start' },
  cornerBack: { position: 'absolute', left: CORNER_INSET, top: CORNER_INSET, maxWidth: '45%' },
  slotTouch: {
    position: 'absolute',
    left: 0,
    top: 0,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 1,
  },
  slot: {
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: rgba('#ffffff', 0.32),
    backgroundColor: rgba('#ffffff', 0.05),
  },
  slotText: {
    color: rgba('#ffffff', 0.62),
    fontWeight: '700',
    letterSpacing: 0.3,
  },
  // Man-down hole from a red card: red and inert.
  slotDown: {
    borderColor: rgba('#e23b46', 0.7),
    backgroundColor: rgba('#e23b46', 0.12),
  },
  slotTextDown: { color: rgba('#ff9aa2', 0.95) },
  stage: {
    position: 'relative',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 10 },
    shadowRadius: 24,
    shadowOpacity: 0.55,
    elevation: 12,
  },
  clip: { borderRadius: radius.md, overflow: 'hidden' },
  rim: {
    ...StyleSheet.absoluteFill,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: 'rgba(233,237,246,0.10)',
  },
});
