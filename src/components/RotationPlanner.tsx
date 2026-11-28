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
import { useMatch } from '../store/useMatch';
import { lineupsOf, lineupCounts } from '../lib/rotation';
import {
  badgeLabel,
  FOUL_OUT,
  isFouledOutLax,
  type Player,
  type RotationPlan,
} from '../lib/types';
import { theme, radius, mix } from '../lib/theme';

type Props = { color: string };

type Picking = {
  title: string;
  options: Player[];
  onPick: (id: string) => void;
} | null;

/** First name only — chips and pair rows are narrow. */
const shortName = (p: Player) => p.name.trim().split(/\s+/)[0] ?? p.name;

/**
 * The rotation planner: a strip of pages you swipe through. Page 0 is the
 * starting lineup; every page after it is a wave of swaps (who comes off, who
 * goes on) that shows the full lineup and bench once it's applied. Each wave
 * starts from the lineup the previous one left, so the coach only ever
 * decides the swaps. The plan is saved with the team.
 */
export function RotationPlanner({ color }: Props) {
  const { width } = useWindowDimensions();
  const match = useMatch((s) => s.match);
  const setRotation = useMatch((s) => s.setRotation);
  const applyRotationLineup = useMatch((s) => s.applyRotationLineup);
  const scrollRef = useRef<ScrollView>(null);
  // A page to jump to once the pager has laid out a newly added wave.
  const pendingPage = useRef<number | null>(null);
  const [page, setPage] = useState(0);
  const [picking, setPicking] = useState<Picking>(null);

  if (!match) return null;

  const plan = match.rotation;
  const lineups = lineupsOf(plan);
  const counts = lineupCounts(plan);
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
  const players = (ids: string[]) =>
    ids.map((id) => byId.get(id)).filter((p): p is Player => !!p);

  const update = (fn: (p: RotationPlan) => RotationPlan) => setRotation(fn(plan));
  const tap = () => void Haptics.selectionAsync();

  const goTo = (i: number) => {
    setPage(i);
    scrollRef.current?.scrollTo({ x: i * width, animated: true });
  };
  const onPaged = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    setPage(Math.round(e.nativeEvent.contentOffset.x / width));
  };

  // ---- starters
  const setStarter = (slot: number, id: string) =>
    update((p) => {
      const starters = p.starters.slice();
      if (slot < starters.length) starters[slot] = id;
      else starters.push(id);
      return { ...p, starters };
    });
  const removeStarter = (slot: number) =>
    update((p) => ({ ...p, starters: p.starters.filter((_, i) => i !== slot) }));
  const useCourt = () => {
    tap();
    update((p) => ({
      ...p,
      starters: match.roster
        .filter((x) => x.onField)
        .map((x) => x.id)
        .slice(0, size),
    }));
  };

  // ---- waves
  const addWave = (reverseOf?: number) => {
    tap();
    const src = reverseOf != null ? plan.waves[reverseOf] : undefined;
    const wave = src
      ? { out: src.in.filter(Boolean), in: src.out.filter(Boolean) }
      : { out: [], in: [] };
    update((p) => ({ ...p, waves: [...p.waves, wave] }));
    pendingPage.current = plan.waves.length + 1;
  };
  const deleteWave = (k: number) => {
    tap();
    update((p) => ({ ...p, waves: p.waves.filter((_, i) => i !== k) }));
    // Land on the wave that took its place, or the last page if it was last.
    goTo(Math.min(k + 1, plan.waves.length - 1));
  };
  const onPagerSized = () => {
    if (pendingPage.current == null) return;
    const i = pendingPage.current;
    pendingPage.current = null;
    goTo(i);
  };
  const addPair = (k: number) =>
    update((p) => ({
      ...p,
      waves: p.waves.map((w, i) =>
        i === k ? { out: [...w.out, ''], in: [...w.in, ''] } : w
      ),
    }));
  const removePair = (k: number, i: number) =>
    update((p) => ({
      ...p,
      waves: p.waves.map((w, j) =>
        j === k
          ? { out: w.out.filter((_, x) => x !== i), in: w.in.filter((_, x) => x !== i) }
          : w
      ),
    }));
  const setPair = (k: number, i: number, side: 'out' | 'in', id: string) =>
    update((p) => ({
      ...p,
      waves: p.waves.map((w, j) => {
        if (j !== k) return w;
        const list = w[side].slice();
        list[i] = id;
        return { ...w, [side]: list };
      }),
    }));

  // ---- pickers
  const pickStarter = (slot: number) =>
    setPicking({
      title: 'Starter',
      options: match.roster.filter((p) => !plan.starters.includes(p.id)),
      onPick: (id) => setStarter(slot, id),
    });
  const pickOut = (k: number, i: number) => {
    const before = lineups[k];
    const used = plan.waves[k].out.filter((id, x) => x !== i && id);
    setPicking({
      title: 'Who comes off',
      options: players(before).filter((p) => !used.includes(p.id)),
      onPick: (id) => setPair(k, i, 'out', id),
    });
  };
  const pickIn = (k: number, i: number) => {
    const before = lineups[k];
    const used = plan.waves[k].in.filter((id, x) => x !== i && id);
    setPicking({
      title: 'Who goes on',
      options: match.roster.filter((p) => !before.includes(p.id) && !used.includes(p.id)),
      onPick: (id) => setPair(k, i, 'in', id),
    });
  };

  const pageCount = plan.waves.length + 1;
  const pageLabel = (i: number) => (i === 0 ? 'Starters' : `Wave ${i}`);
  const onCourtNow = match.rotationStep;

  const chip = (p: Player, on: boolean, key?: string) => (
    <View
      key={key ?? p.id}
      style={[
        styles.chip,
        on && { backgroundColor: mix(color, 0.78), borderColor: color },
        unavailable.has(p.id) && styles.chipOff,
      ]}
    >
      <View style={[styles.chipBadge, { backgroundColor: on ? color : theme.surfaceAlt }]}>
        <Text style={styles.chipBadgeText}>{badgeLabel(p)}</Text>
      </View>
      <Text
        style={[styles.chipText, unavailable.has(p.id) && styles.chipTextOff]}
        numberOfLines={1}
      >
        {shortName(p)}
      </Text>
    </View>
  );

  const lineupBlock = (label: string, ids: string[], on: boolean) => {
    const bench = match.roster.filter((p) => !ids.includes(p.id));
    const warn = ids.length !== size;
    return (
      <View style={styles.block}>
        <View style={styles.blockHead}>
          <Text style={styles.cap}>{label}</Text>
          <Text style={[styles.capCount, warn && styles.capWarn]}>
            {ids.length} on court{warn ? ` · need ${size}` : ''}
          </Text>
        </View>
        <View style={styles.chips}>{players(ids).map((p) => chip(p, on))}</View>
        <Text style={[styles.cap, styles.capBench]}>Bench</Text>
        <View style={styles.chips}>
          {bench.length ? bench.map((p) => chip(p, false)) : <Text style={styles.none}>Nobody</Text>}
        </View>
      </View>
    );
  };

  const applyBtn = (i: number) => {
    const here = onCourtNow === i;
    return (
      <Pressable
        style={[styles.applyBtn, here && styles.applyBtnHere]}
        disabled={here}
        onPress={() => {
          void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
          applyRotationLineup(i);
        }}
      >
        <Text style={[styles.applyText, here && styles.applyTextHere]}>
          {here ? 'On the court now ✓' : i === 0 ? 'Put the starters on' : 'Put this lineup on'}
        </Text>
      </Pressable>
    );
  };

  const starterPage = (
    <ScrollView style={{ width }} contentContainerStyle={styles.page} key="starters">
      <View style={styles.pageHead}>
        <Text style={styles.pageTitle}>Starting {size}</Text>
        <Pressable style={styles.smallBtn} onPress={useCourt} hitSlop={6}>
          <Text style={styles.smallBtnText}>Use who's on court</Text>
        </Pressable>
      </View>
      {Array.from({ length: size }).map((_, slot) => {
        const p = byId.get(plan.starters[slot] ?? '');
        return (
          <View key={slot} style={styles.slotRow}>
            <Text style={styles.slotNo}>{slot + 1}</Text>
            <Pressable
              style={[styles.slotBtn, p && { backgroundColor: mix(color, 0.82) }]}
              onPress={() => pickStarter(slot)}
            >
              {p ? (
                <>
                  <View style={[styles.chipBadge, { backgroundColor: color }]}>
                    <Text style={styles.chipBadgeText}>{badgeLabel(p)}</Text>
                  </View>
                  <Text style={styles.slotName} numberOfLines={1}>
                    {p.name}
                  </Text>
                </>
              ) : (
                <Text style={styles.slotEmpty}>Tap to pick</Text>
              )}
            </Pressable>
            {p && (
              <Pressable onPress={() => removeStarter(slot)} hitSlop={8} style={styles.x}>
                <Text style={styles.xText}>×</Text>
              </Pressable>
            )}
          </View>
        );
      })}
      {applyBtn(0)}
      {plan.waves.length === 0 && (
        <Pressable style={styles.addWave} onPress={() => addWave()}>
          <Text style={styles.addWaveText}>+ Add the first wave of subs</Text>
        </Pressable>
      )}
    </ScrollView>
  );

  const wavePage = (k: number) => {
    const w = plan.waves[k];
    const before = lineups[k];
    const after = lineups[k + 1];
    const benchBefore = match.roster.filter((p) => !before.includes(p.id));
    const canAddPair = w.out.length < Math.min(before.length, benchBefore.length);
    const isLast = k === plan.waves.length - 1;
    return (
      <ScrollView style={{ width }} contentContainerStyle={styles.page} key={`w${k}`}>
        <View style={styles.pageHead}>
          <Text style={styles.pageTitle}>Wave {k + 1}</Text>
          <Pressable style={styles.smallBtn} onPress={() => deleteWave(k)} hitSlop={6}>
            <Text style={[styles.smallBtnText, { color: theme.danger }]}>Delete</Text>
          </Pressable>
        </View>

        <Text style={styles.cap}>Swaps</Text>
        {w.out.map((outId, i) => {
          const o = byId.get(outId);
          const n = byId.get(w.in[i] ?? '');
          return (
            <View key={i} style={styles.pairRow}>
              <Pressable style={styles.pairBtn} onPress={() => pickOut(k, i)}>
                <Text style={styles.pairCap}>OFF</Text>
                <Text style={[styles.pairName, !o && styles.slotEmpty]} numberOfLines={1}>
                  {o ? shortName(o) : 'pick'}
                </Text>
              </Pressable>
              <Text style={styles.arrow}>→</Text>
              <Pressable
                style={[styles.pairBtn, n && { backgroundColor: mix(color, 0.82) }]}
                onPress={() => pickIn(k, i)}
              >
                <Text style={styles.pairCap}>ON</Text>
                <Text style={[styles.pairName, !n && styles.slotEmpty]} numberOfLines={1}>
                  {n ? shortName(n) : 'pick'}
                </Text>
              </Pressable>
              <Pressable onPress={() => removePair(k, i)} hitSlop={8} style={styles.x}>
                <Text style={styles.xText}>×</Text>
              </Pressable>
            </View>
          );
        })}
        {canAddPair && (
          <Pressable style={styles.addPair} onPress={() => addPair(k)}>
            <Text style={styles.addPairText}>+ Add a swap</Text>
          </Pressable>
        )}

        {lineupBlock('After this wave', after, true)}
        {applyBtn(k + 1)}

        {isLast && (
          <View style={styles.addRow}>
            <Pressable style={[styles.addWave, styles.addWaveHalf]} onPress={() => addWave()}>
              <Text style={styles.addWaveText}>+ Next wave</Text>
            </Pressable>
            {w.out.some(Boolean) && (
              <Pressable
                style={[styles.addWave, styles.addWaveHalf]}
                onPress={() => addWave(k)}
              >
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
      {/* Page strip: tap to jump, + adds a wave. */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.tabs}
      >
        {Array.from({ length: pageCount }).map((_, i) => {
          const on = i === page;
          return (
            <Pressable
              key={i}
              style={[styles.tab, on && styles.tabOn, onCourtNow === i && styles.tabNow]}
              onPress={() => {
                tap();
                goTo(i);
              }}
            >
              <Text style={[styles.tabText, on && styles.tabTextOn]}>{pageLabel(i)}</Text>
            </Pressable>
          );
        })}
        <Pressable style={styles.tab} onPress={() => addWave()}>
          <Text style={styles.tabText}>+</Text>
        </Pressable>
      </ScrollView>

      <ScrollView
        ref={scrollRef}
        horizontal
        pagingEnabled
        showsHorizontalScrollIndicator={false}
        onMomentumScrollEnd={onPaged}
        onContentSizeChange={onPagerSized}
        style={styles.pager}
      >
        {starterPage}
        {plan.waves.map((_, k) => wavePage(k))}
      </ScrollView>

      {/* How many lineups each player is in, so time balances out. */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.counts}
      >
        {match.roster.map((p) => {
          const n = counts[p.id] ?? 0;
          return (
            <View key={p.id} style={[styles.countChip, n === 0 && styles.countChipZero]}>
              <Text style={styles.countBadge}>{badgeLabel(p)}</Text>
              <Text style={styles.countText}>
                {n}/{lineups.length}
              </Text>
            </View>
          );
        })}
      </ScrollView>

      <Modal visible={!!picking} transparent animationType="fade" onRequestClose={() => setPicking(null)}>
        <Pressable style={styles.backdrop} onPress={() => setPicking(null)} />
        <View style={styles.pickCard}>
          <Text style={styles.pickTitle}>{picking?.title}</Text>
          {picking && picking.options.length === 0 && (
            <Text style={styles.none}>Nobody left to pick.</Text>
          )}
          <ScrollView style={styles.pickList}>
            {picking?.options.map((p) => (
              <Pressable
                key={p.id}
                style={styles.pickRow}
                onPress={() => {
                  tap();
                  picking.onPick(p.id);
                  setPicking(null);
                }}
              >
                <View style={[styles.chipBadge, { backgroundColor: color }]}>
                  <Text style={styles.chipBadgeText}>{badgeLabel(p)}</Text>
                </View>
                <Text
                  style={[styles.pickName, unavailable.has(p.id) && styles.chipTextOff]}
                  numberOfLines={1}
                >
                  {p.name}
                </Text>
              </Pressable>
            ))}
          </ScrollView>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  tabs: { paddingHorizontal: 16, paddingVertical: 8, gap: 6 },
  tab: {
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: radius.pill,
    backgroundColor: theme.control,
    borderWidth: 1,
    borderColor: theme.controlBorder,
  },
  tabOn: { backgroundColor: theme.text, borderColor: theme.text },
  tabNow: { borderColor: theme.live },
  tabText: { color: theme.text, fontWeight: '700', fontSize: 13 },
  tabTextOn: { color: theme.bg },
  pager: { flex: 1 },
  page: { paddingHorizontal: 16, paddingTop: 4, paddingBottom: 16, gap: 8 },
  pageHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 4,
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
  cap: {
    color: theme.textDim,
    fontSize: 11,
    fontWeight: '600',
    letterSpacing: 0.5,
    textTransform: 'uppercase',
  },
  capBench: { marginTop: 8 },
  capCount: { color: theme.textDim, fontSize: 12, fontWeight: '700' },
  capWarn: { color: theme.queued },
  slotRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  slotNo: { color: theme.textDim, width: 16, fontWeight: '800', fontSize: 14, textAlign: 'right' },
  slotBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 8,
    paddingHorizontal: 10,
    borderRadius: radius.md,
    backgroundColor: theme.surface,
    borderWidth: 1,
    borderColor: theme.border,
    minHeight: 44,
  },
  slotName: { flex: 1, color: theme.text, fontSize: 15, fontWeight: '600' },
  slotEmpty: { color: theme.textDim, fontSize: 14, fontWeight: '600' },
  x: { paddingHorizontal: 4 },
  xText: { color: theme.textDim, fontSize: 22, fontWeight: '700', lineHeight: 24 },
  pairRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  pairBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 9,
    paddingHorizontal: 10,
    borderRadius: radius.md,
    backgroundColor: theme.surface,
    borderWidth: 1,
    borderColor: theme.border,
    minHeight: 44,
  },
  pairCap: { color: theme.textDim, fontSize: 10, fontWeight: '800', letterSpacing: 0.6 },
  pairName: { flex: 1, color: theme.text, fontSize: 15, fontWeight: '700' },
  arrow: { color: theme.textDim, fontSize: 18, fontWeight: '700' },
  addPair: { paddingVertical: 8, alignSelf: 'flex-start' },
  addPairText: { color: theme.live, fontWeight: '800', fontSize: 14 },
  block: {
    marginTop: 6,
    padding: 12,
    borderRadius: radius.lg,
    backgroundColor: theme.surface,
    borderWidth: 1,
    borderColor: theme.border,
    gap: 6,
  },
  blockHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingLeft: 3,
    paddingRight: 10,
    paddingVertical: 3,
    borderRadius: radius.pill,
    backgroundColor: theme.control,
    borderWidth: 1,
    borderColor: theme.controlBorder,
    maxWidth: 150,
  },
  chipOff: { opacity: 0.45 },
  chipBadge: {
    width: 26,
    height: 26,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  chipBadgeText: { color: theme.onAccent, fontWeight: '800', fontSize: 11 },
  chipText: { color: theme.text, fontWeight: '700', fontSize: 13 },
  chipTextOff: { textDecorationLine: 'line-through', color: theme.textDim },
  none: { color: theme.textDim, fontSize: 13, paddingVertical: 4 },
  applyBtn: {
    marginTop: 8,
    paddingVertical: 13,
    borderRadius: radius.lg,
    backgroundColor: theme.live,
    alignItems: 'center',
  },
  applyBtnHere: { backgroundColor: theme.control, borderWidth: 1, borderColor: theme.live },
  applyText: { color: theme.onAccent, fontWeight: '800', fontSize: 15 },
  applyTextHere: { color: theme.live },
  addRow: { flexDirection: 'row', gap: 8 },
  addWave: {
    marginTop: 4,
    paddingVertical: 12,
    borderRadius: radius.lg,
    backgroundColor: theme.control,
    borderWidth: 1,
    borderColor: theme.controlBorder,
    alignItems: 'center',
  },
  addWaveHalf: { flex: 1 },
  addWaveText: { color: theme.text, fontWeight: '800', fontSize: 14 },
  counts: { paddingHorizontal: 16, paddingVertical: 10, gap: 6 },
  countChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: radius.pill,
    backgroundColor: theme.surface,
    borderWidth: 1,
    borderColor: theme.border,
  },
  countChipZero: { borderColor: theme.queued },
  countBadge: { color: theme.text, fontWeight: '800', fontSize: 12 },
  countText: { color: theme.textDim, fontWeight: '700', fontSize: 12, fontVariant: ['tabular-nums'] },
  backdrop: { ...StyleSheet.absoluteFill, backgroundColor: theme.scrim },
  pickCard: {
    position: 'absolute',
    left: 12,
    right: 12,
    bottom: 24,
    backgroundColor: theme.surface,
    borderRadius: radius.xl,
    borderWidth: 1,
    borderColor: theme.border,
    padding: 18,
    maxHeight: '70%',
  },
  pickTitle: { color: theme.text, fontSize: 18, fontWeight: '800', marginBottom: 8 },
  pickList: { flexGrow: 0 },
  pickRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 11,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: theme.border,
  },
  pickName: { flex: 1, color: theme.text, fontSize: 16, fontWeight: '600' },
});
