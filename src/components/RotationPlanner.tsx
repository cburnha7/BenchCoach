import React, { useRef, useState } from 'react';
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from 'react-native';
import * as Haptics from 'expo-haptics';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';
import { useMatch } from '../store/useMatch';
import { lineupCounts, streakAt, waveDiff } from '../lib/rotation';
import { badgeLabel, FOUL_OUT, isFouledOutLax, type Player } from '../lib/types';
import { theme, radius, mix } from '../lib/theme';

type Props = { color: string };

/** Court rows have a fixed height so a lifted tile can be swapped by stride. */
const ROW_H = 58;
const ROW_GAP = 8;

/** First name only, for the off/on summary line. */
const shortName = (p: Player) => p.name.trim().split(/\s+/)[0] ?? p.name;

/**
 * The rotation planner: pages you swipe through, one per wave (Wave 1 is the
 * opening five, each later wave the court after the next round of subs).
 * Each page is the roster laid out like the Squad list — who's on the court
 * on top, the bench below — and you tap a player to move them off or on. A
 * new wave starts as a copy of the one before it, so you only change the
 * swaps. Rows flag consecutive waves on (or off) so nobody gets forgotten.
 * The plan is saved with the team.
 */
export function RotationPlanner({ color }: Props) {
  const { width } = useWindowDimensions();
  const match = useMatch((s) => s.match);
  const setRotation = useMatch((s) => s.setRotation);
  const scrollRef = useRef<ScrollView>(null);
  // A page to jump to once the pager has laid out a newly added wave.
  const pendingPage = useRef<number | null>(null);
  const [page, setPage] = useState(0);
  // The sub popup: tapping one of the five (`outId`) lists the bench and the
  // pick takes that exact position; tapping a bench player when the five are
  // full (`inId`) lists the positions and the pick is who they replace.
  const [sub, setSub] = useState<{ k: number; outId?: string; inId?: string } | null>(null);
  // While a court tile is lifted, neither the page nor the pager may scroll.
  const [dragging, setDragging] = useState(false);

  if (!match) return null;

  const lineups = match.rotation.lineups;
  const counts = lineupCounts(match.rotation);
  const size = match.size;
  const byId = new Map(match.roster.map((p) => [p.id, p]));
  const unavailable = new Set(
    match.roster
      .filter(
        (p) =>
          match.scratched.includes(p.id) ||
          match.cards[p.id] === 'red' ||
          (match.fouls[p.id] ?? 0) >= FOUL_OUT ||
          isFouledOutLax(match.penalties[p.id])
      )
      .map((p) => p.id)
  );
  const nameList = (ids: string[]) =>
    ids.map((id) => byId.get(id)).filter((p): p is Player => !!p).map(shortName).join(', ');

  const tap = () => void Haptics.selectionAsync();
  const setLineups = (next: string[][]) => setRotation({ lineups: next });
  const setLineup = (k: number, lineup: string[]) =>
    setLineups(lineups.map((l, i) => (i === k ? lineup : l)));

  const goTo = (i: number) => {
    setPage(i);
    scrollRef.current?.scrollTo({ x: i * width, animated: true });
  };
  const onPaged = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    setPage(Math.round(e.nativeEvent.contentOffset.x / width));
  };
  const onPagerSized = () => {
    if (pendingPage.current == null) return;
    const i = pendingPage.current;
    pendingPage.current = null;
    goTo(i);
  };

  // ---- editing a page's lineup
  /** Tapping one of the five opens the bench popup for that position. */
  const tapCourt = (k: number, id: string) => {
    tap();
    setSub({ k, outId: id });
  };
  /** Tapping a bench player fills an open spot, or asks which position. */
  const tapBench = (k: number, id: string) => {
    tap();
    const lineup = lineups[k];
    if (lineup.length < size) setLineup(k, [...lineup, id]);
    else setSub({ k, inId: id });
  };
  /** `inId` takes `outId`'s position (same index, so 1–5 hold). */
  const replace = (k: number, outId: string, inId: string) => {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    setLineup(
      k,
      lineups[k].map((x) => (x === outId ? inId : x))
    );
    setSub(null);
  };
  /** Drag-and-drop among the five: positions a and b trade players. */
  const swapPositions = (k: number, a: number, b: number) => {
    const lineup = lineups[k].slice();
    if (!lineup[a] || !lineup[b]) return;
    [lineup[a], lineup[b]] = [lineup[b], lineup[a]];
    setLineup(k, lineup);
  };
  const vacate = (k: number, outId: string) => {
    tap();
    setLineup(
      k,
      lineups[k].filter((x) => x !== outId)
    );
    setSub(null);
  };
  const addWave = (from: number) => {
    tap();
    // The new wave starts as a copy of `from` (the page before it, or the one
    // before that for "send them back").
    setLineups([...lineups, lineups[from].slice()]);
    pendingPage.current = lineups.length;
  };
  const deleteWave = (k: number) => {
    tap();
    setLineups(lineups.filter((_, i) => i !== k));
    goTo(Math.min(k, lineups.length - 2));
  };

  const onCourtNow = match.rotationStep;
  const pageLabel = (i: number) => `Wave ${i + 1}`;

  const row = (p: Player, on: boolean, k: number, slot?: number) => {
    const off = unavailable.has(p.id);
    const n = counts[p.id] ?? 0;
    // Consecutive waves in this state, ending here: 2+ is worth a flag.
    const run = streakAt(match.rotation, k, p.id, on);
    return (
      <Pressable
        key={p.id}
        style={[
          styles.row,
          on && styles.rowCourt,
          on && { backgroundColor: mix(color, 0.86) },
          off && styles.rowOff,
        ]}
        onPress={() => (on ? tapCourt(k, p.id) : tapBench(k, p.id))}
      >
        {on && <View style={[styles.accentBar, { backgroundColor: color }]} />}
        {slot != null && <Text style={styles.slotNo}>{slot}</Text>}
        <View
          style={[
            styles.badge,
            { backgroundColor: on ? color : theme.surfaceAlt, opacity: off ? 0.4 : 1 },
          ]}
        >
          <Text style={styles.badgeText}>{badgeLabel(p)}</Text>
        </View>
        <Text style={[styles.name, off && styles.nameOff]} numberOfLines={1}>
          {p.name}
        </Text>
        {run >= 2 && (
          <Text style={[styles.run, on ? styles.runOn : styles.runOff]}>
            {run} {on ? 'on' : 'off'} in a row
          </Text>
        )}
        <Text style={[styles.count, n === 0 && styles.countZero]}>
          {n}/{lineups.length}
        </Text>
      </Pressable>
    );
  };

  const pageView = (k: number) => {
    const lineup = lineups[k];
    const court = lineup.map((id) => byId.get(id)).filter((p): p is Player => !!p);
    // Bench: available players first, then anyone inactive (scratched, fouled
    // out, sent off) greyed at the bottom.
    const benchAll = match.roster.filter((p) => !lineup.includes(p.id));
    const bench = [
      ...benchAll.filter((p) => !unavailable.has(p.id)),
      ...benchAll.filter((p) => unavailable.has(p.id)),
    ];
    const warn = lineup.length !== size;
    const diff = k > 0 ? waveDiff(match.rotation, k) : null;
    const isLast = k === lineups.length - 1;
    return (
      <ScrollView
        key={k}
        style={{ width }}
        contentContainerStyle={styles.page}
        showsVerticalScrollIndicator={false}
        scrollEnabled={!dragging}
      >
        <View style={styles.pageHead}>
          <Text style={styles.pageTitle}>{pageLabel(k)}</Text>
          {k > 0 && (
            <Pressable style={styles.smallBtn} onPress={() => deleteWave(k)} hitSlop={6}>
              <Text style={[styles.smallBtnText, { color: theme.danger }]}>Delete</Text>
            </Pressable>
          )}
        </View>
        {diff && (
          <Text style={styles.diff} numberOfLines={2}>
            {diff.out.length || diff.in.length
              ? `Off: ${nameList(diff.out) || '—'}   ·   On: ${nameList(diff.in) || '—'}`
              : 'Same five as the wave before — tap players to change it'}
          </Text>
        )}

        <View style={styles.capRow}>
          <Text style={styles.cap}>On court</Text>
          <Text style={[styles.capCount, warn && styles.capWarn]}>
            {lineup.length} of {size}
            {lineup.length > size ? ' · too many' : ''}
          </Text>
        </View>
        {court.length ? (
          <SwapList
            items={court}
            render={(p, i) => row(p, true, k, i + 1)}
            onSwap={(a, b) => swapPositions(k, a, b)}
            onDragging={setDragging}
          />
        ) : (
          <Text style={styles.none}>Tap bench players to put them on.</Text>
        )}

        <View style={[styles.capRow, styles.capRowGap]}>
          <Text style={styles.cap}>Bench</Text>
          <Text style={styles.capCount}>
            {lineup.length >= size ? 'tap a position above to sub' : 'tap to put on'}
          </Text>
        </View>
        {bench.length ? bench.map((p) => row(p, false, k)) : <Text style={styles.none}>Nobody</Text>}

        {isLast && (
          <View style={[styles.addRow, styles.addRowGap]}>
            <Pressable style={[styles.addWave, styles.addWaveHalf]} onPress={() => addWave(k)}>
              <Text style={styles.addWaveText}>+ Next wave</Text>
            </Pressable>
            {k > 0 && (
              <Pressable style={[styles.addWave, styles.addWaveHalf]} onPress={() => addWave(k - 1)}>
                <Text style={styles.addWaveText}>+ Send them back</Text>
              </Pressable>
            )}
          </View>
        )}
      </ScrollView>
    );
  };

  return (
    <View style={styles.root}>
      {/* Page strip: tap to jump; + adds a wave after the last one. */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={styles.tabsScroll}
        contentContainerStyle={styles.tabs}
      >
        {lineups.map((_, i) => {
          const on = i === page;
          return (
            <Pressable
              key={i}
              style={[styles.tab, on && styles.tabOn, onCourtNow === i && !on && styles.tabNow]}
              onPress={() => {
                tap();
                goTo(i);
              }}
            >
              <Text style={[styles.tabText, on && styles.tabTextOn]}>{pageLabel(i)}</Text>
            </Pressable>
          );
        })}
        <Pressable style={styles.tab} onPress={() => addWave(lineups.length - 1)}>
          <Text style={styles.tabText}>+ Wave</Text>
        </Pressable>
      </ScrollView>

      <ScrollView
        ref={scrollRef}
        horizontal
        pagingEnabled
        showsHorizontalScrollIndicator={false}
        onMomentumScrollEnd={onPaged}
        onContentSizeChange={onPagerSized}
        scrollEnabled={!dragging}
        style={styles.pager}
      >
        {lineups.map((_, k) => pageView(k))}
      </ScrollView>

      <SubPopup
        sub={sub}
        lineups={lineups}
        roster={match.roster}
        unavailable={unavailable}
        color={color}
        onReplace={replace}
        onVacate={vacate}
        onClose={() => setSub(null)}
      />
    </View>
  );
}

/**
 * The five on the court, with hold-and-drag to swap positions. Hold a tile
 * and it lifts and follows the finger; the tile it's over slides into the
 * vacated slot as a preview; release and the two trade positions. A plain
 * tap still goes through to the row (the sub popup).
 */
function SwapList({
  items,
  render,
  onSwap,
  onDragging,
}: {
  items: Player[];
  render: (p: Player, i: number) => React.ReactNode;
  onSwap: (a: number, b: number) => void;
  onDragging: (on: boolean) => void;
}) {
  const dragIndex = useSharedValue(-1);
  const dragY = useSharedValue(0);
  const stride = ROW_H + ROW_GAP;
  return (
    <View style={{ height: Math.max(0, items.length * stride - ROW_GAP) }}>
      {items.map((p, i) => (
        <SwapRow
          key={p.id}
          index={i}
          count={items.length}
          stride={stride}
          dragIndex={dragIndex}
          dragY={dragY}
          onSwap={onSwap}
          onDragging={onDragging}
        >
          {render(p, i)}
        </SwapRow>
      ))}
    </View>
  );
}

function SwapRow({
  index,
  count,
  stride,
  dragIndex,
  dragY,
  onSwap,
  onDragging,
  children,
}: {
  index: number;
  count: number;
  stride: number;
  dragIndex: SharedValue<number>;
  dragY: SharedValue<number>;
  onSwap: (a: number, b: number) => void;
  onDragging: (on: boolean) => void;
  children: React.ReactNode;
}) {
  const last = count - 1;
  const lift = () => {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    onDragging(true);
  };
  const drop = (from: number, to: number) => {
    if (from !== to) {
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
      onSwap(from, to);
    }
    onDragging(false);
  };

  const pan = Gesture.Pan()
    .activateAfterLongPress(180)
    .onStart(() => {
      dragIndex.value = index;
      dragY.value = 0;
      runOnJS(lift)();
    })
    .onUpdate((e) => {
      dragY.value = e.translationY;
    })
    .onFinalize(() => {
      const raw = Math.round((index * stride + dragY.value) / stride);
      const target = Math.max(0, Math.min(last, raw));
      dragIndex.value = -1;
      dragY.value = 0;
      runOnJS(drop)(index, target);
    });

  const style = useAnimatedStyle(() => {
    const d = dragIndex.value;
    if (d === index) {
      return {
        transform: [{ translateY: index * stride + dragY.value }, { scale: 1.03 }],
        zIndex: 100,
        shadowOpacity: 0.45,
      };
    }
    if (d === -1) {
      return { transform: [{ translateY: index * stride }, { scale: 1 }], zIndex: 1, shadowOpacity: 0 };
    }
    // Another tile is lifted: if it's over this one, slide into its slot.
    const raw = Math.round((d * stride + dragY.value) / stride);
    const target = Math.max(0, Math.min(last, raw));
    const slot = target === index ? d : index;
    return {
      transform: [{ translateY: withTiming(slot * stride, { duration: 150 }) }, { scale: 1 }],
      zIndex: 1,
      shadowOpacity: 0,
    };
  });

  return (
    <Animated.View style={[styles.swapRow, { height: ROW_H }, style]}>
      <GestureDetector gesture={pan}>
        <View>{children}</View>
      </GestureDetector>
    </Animated.View>
  );
}

type PopupProps = {
  sub: { k: number; outId?: string; inId?: string } | null;
  lineups: string[][];
  roster: Player[];
  unavailable: Set<string>;
  color: string;
  onReplace: (k: number, outId: string, inId: string) => void;
  onVacate: (k: number, outId: string) => void;
  onClose: () => void;
};

/**
 * The sub popup for a rotation page. For a court player: the bench, and the
 * pick takes their position. For a bench player (five already on): the five
 * positions, and the pick is who they replace.
 */
function SubPopup({ sub, lineups, roster, unavailable, color, onReplace, onVacate, onClose }: PopupProps) {
  const byId = new Map(roster.map((p) => [p.id, p]));
  const lineup = sub ? lineups[sub.k] ?? [] : [];
  const subject = sub ? byId.get(sub.outId ?? sub.inId ?? '') : undefined;
  const forCourt = !!sub?.outId;
  // Inactive players (scratched, fouled out, sent off) aren't offered.
  const options: { p: Player; pos?: number }[] = forCourt
    ? roster.filter((p) => !lineup.includes(p.id) && !unavailable.has(p.id)).map((p) => ({ p }))
    : lineup
        .map((id, i) => ({ p: byId.get(id), pos: i + 1 }))
        .filter((x): x is { p: Player; pos: number } => !!x.p);
  const position = forCourt && sub ? lineup.indexOf(sub.outId!) + 1 : 0;

  return (
    <Modal visible={!!sub} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose} />
      <View style={styles.popup}>
        <View style={styles.popupHead}>
          <View style={[styles.badge, { backgroundColor: color }]}>
            <Text style={styles.badgeText}>{subject ? badgeLabel(subject) : ''}</Text>
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.popupTitle} numberOfLines={1}>
              {subject?.name ?? ''}
            </Text>
            <Text style={styles.popupSub}>
              {forCourt
                ? `position ${position} · tap who takes it`
                : 'tap the position they take'}
            </Text>
          </View>
          <Pressable onPress={onClose} hitSlop={10}>
            <Text style={styles.popupClose}>✕</Text>
          </Pressable>
        </View>
        {options.length === 0 && <Text style={styles.none}>Nobody available on the bench.</Text>}
        <ScrollView style={styles.popupList}>
          {options.map(({ p, pos }) => (
            <Pressable
              key={p.id}
              style={styles.popupRow}
              onPress={() =>
                sub && (forCourt ? onReplace(sub.k, sub.outId!, p.id) : onReplace(sub.k, p.id, sub.inId!))
              }
            >
              {pos != null && <Text style={styles.slotNo}>{pos}</Text>}
              <View style={[styles.badge, { backgroundColor: pos != null ? color : theme.surfaceAlt }]}>
                <Text style={styles.badgeText}>{badgeLabel(p)}</Text>
              </View>
              <Text style={[styles.name, unavailable.has(p.id) && styles.nameOff]} numberOfLines={1}>
                {p.name}
              </Text>
            </Pressable>
          ))}
        </ScrollView>
        {forCourt && sub && (
          <Pressable style={styles.vacate} onPress={() => onVacate(sub.k, sub.outId!)} hitSlop={6}>
            <Text style={styles.vacateText}>Leave the position empty</Text>
          </Pressable>
        )}
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  // ScrollViews default to flexGrow: 1; without this the strip takes a share
  // of the sheet's height and its pills stretch into tall columns.
  tabsScroll: { flexGrow: 0 },
  tabs: { paddingHorizontal: 16, paddingVertical: 10, gap: 6, alignItems: 'center' },
  tab: {
    height: 34,
    paddingHorizontal: 14,
    borderRadius: radius.pill,
    backgroundColor: theme.control,
    borderWidth: 1,
    borderColor: theme.controlBorder,
    justifyContent: 'center',
  },
  tabOn: { backgroundColor: theme.text, borderColor: theme.text },
  tabNow: { borderColor: theme.live },
  tabText: { color: theme.text, fontWeight: '700', fontSize: 13 },
  tabTextOn: { color: theme.bg },
  pager: { flex: 1 },
  page: { paddingHorizontal: 16, paddingTop: 2, paddingBottom: 28, gap: 8 },
  pageHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  pageTitle: { color: theme.text, fontSize: 20, fontWeight: '800' },
  smallBtn: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: radius.pill,
    backgroundColor: theme.control,
    borderWidth: 1,
    borderColor: theme.controlBorder,
  },
  smallBtnText: { color: theme.text, fontWeight: '700', fontSize: 13 },
  diff: { color: theme.textDim, fontSize: 13, fontWeight: '600', lineHeight: 18 },
  capRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 4,
  },
  capRowGap: { marginTop: 10 },
  cap: {
    color: theme.textDim,
    fontSize: 11,
    fontWeight: '600',
    letterSpacing: 0.5,
    textTransform: 'uppercase',
  },
  capCount: { color: theme.textDim, fontSize: 12, fontWeight: '700' },
  capWarn: { color: theme.queued },
  none: { color: theme.textDim, fontSize: 13, paddingVertical: 6 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 10,
    paddingLeft: 12,
    paddingRight: 14,
    borderRadius: radius.md,
    backgroundColor: theme.surface,
    borderWidth: 1,
    borderColor: 'transparent',
    overflow: 'hidden',
  },
  rowOff: { opacity: 0.45 },
  /** Court rows: fixed height so they can be swapped by stride. */
  rowCourt: { height: ROW_H, marginBottom: 0 },
  swapRow: {
    position: 'absolute',
    left: 0,
    right: 0,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 6 },
    shadowRadius: 10,
  },
  accentBar: {
    position: 'absolute',
    left: 0,
    top: 0,
    bottom: 0,
    width: 4,
    borderTopRightRadius: 2,
    borderBottomRightRadius: 2,
  },
  badge: {
    width: 36,
    height: 36,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeText: { color: theme.onAccent, fontWeight: '800', fontSize: 15 },
  name: { flex: 1, color: theme.text, fontSize: 16, fontWeight: '600' },
  nameOff: { color: theme.textDim, textDecorationLine: 'line-through' },
  count: {
    color: theme.textDim,
    fontSize: 13,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
    minWidth: 34,
    textAlign: 'right',
  },
  countZero: { color: theme.queued },
  run: { fontSize: 11, fontWeight: '800', textTransform: 'uppercase', letterSpacing: 0.3 },
  runOn: { color: theme.queued },
  runOff: { color: theme.textDim },
  slotNo: {
    color: theme.textDim,
    fontSize: 14,
    fontWeight: '800',
    width: 14,
    textAlign: 'center',
    marginRight: -4,
    fontVariant: ['tabular-nums'],
  },
  backdrop: { ...StyleSheet.absoluteFill, backgroundColor: theme.scrim },
  popup: {
    position: 'absolute',
    left: 12,
    right: 12,
    bottom: 24,
    backgroundColor: theme.surface,
    borderRadius: radius.xl,
    borderWidth: 1,
    borderColor: theme.border,
    padding: 18,
    maxHeight: '72%',
  },
  popupHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingBottom: 12,
    marginBottom: 4,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: theme.border,
  },
  popupTitle: { color: theme.text, fontSize: 18, fontWeight: '800' },
  popupSub: { color: theme.textDim, fontSize: 13, marginTop: 2 },
  popupClose: { color: theme.textDim, fontSize: 18, paddingHorizontal: 4 },
  popupList: { flexGrow: 0 },
  popupRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 11,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: theme.border,
  },
  vacate: { alignItems: 'center', paddingTop: 14, paddingBottom: 2 },
  vacateText: { color: theme.danger, fontWeight: '800', fontSize: 14 },
  addRow: { flexDirection: 'row', gap: 8 },
  addRowGap: { marginTop: 10 },
  addWave: {
    paddingVertical: 12,
    borderRadius: radius.lg,
    backgroundColor: theme.control,
    borderWidth: 1,
    borderColor: theme.controlBorder,
    alignItems: 'center',
  },
  addWaveHalf: { flex: 1 },
  addWaveText: { color: theme.text, fontWeight: '800', fontSize: 14 },
});
