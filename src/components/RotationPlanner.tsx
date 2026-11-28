import React, { useRef, useState } from 'react';
import {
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
import { lineupCounts, waveDiff } from '../lib/rotation';
import { badgeLabel, FOUL_OUT, isFouledOutLax, type Player } from '../lib/types';
import { theme, radius, mix } from '../lib/theme';

type Props = { color: string };

/** First name only, for the off/on summary line. */
const shortName = (p: Player) => p.name.trim().split(/\s+/)[0] ?? p.name;

/**
 * The rotation planner: pages you swipe through, one per lineup. Page 0 is
 * the starters; every page after it is the court after the next wave of subs.
 * Each page is the roster laid out like the Squad list — who's on the court
 * on top, the bench below — and you tap a player to move them off or on. A
 * new wave starts as a copy of the lineup before it, so you only change the
 * swaps. The plan is saved with the team.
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
  // A bench player picked while the court is full: the next court player
  // tapped swaps with them.
  const [pendingIn, setPendingIn] = useState<string | null>(null);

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
    setPendingIn(null);
    scrollRef.current?.scrollTo({ x: i * width, animated: true });
  };
  const onPaged = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    setPage(Math.round(e.nativeEvent.contentOffset.x / width));
    setPendingIn(null);
  };
  const onPagerSized = () => {
    if (pendingPage.current == null) return;
    const i = pendingPage.current;
    pendingPage.current = null;
    goTo(i);
  };

  // ---- editing a page's lineup
  const takeOff = (k: number, id: string) => {
    tap();
    const lineup = lineups[k].filter((x) => x !== id);
    if (pendingIn && !lineup.includes(pendingIn)) {
      lineup.push(pendingIn);
      setPendingIn(null);
    }
    setLineup(k, lineup);
  };
  const putOn = (k: number, id: string) => {
    tap();
    const lineup = lineups[k];
    if (lineup.length < size) {
      setLineup(k, [...lineup, id]);
      setPendingIn(null);
    } else {
      // Court is full: remember them, the next court player tapped swaps.
      setPendingIn((cur) => (cur === id ? null : id));
    }
  };
  const useCourt = () => {
    tap();
    setLineup(
      0,
      match.roster
        .filter((p) => p.onField)
        .map((p) => p.id)
        .slice(0, size)
    );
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
  const pageLabel = (i: number) => (i === 0 ? 'Starters' : `Wave ${i}`);

  const row = (p: Player, on: boolean, k: number) => {
    const off = unavailable.has(p.id);
    const pending = pendingIn === p.id;
    const n = counts[p.id] ?? 0;
    return (
      <Pressable
        key={p.id}
        style={[
          styles.row,
          on && { backgroundColor: mix(color, 0.86) },
          pending && styles.rowPending,
        ]}
        onPress={() => (on ? takeOff(k, p.id) : putOn(k, p.id))}
      >
        {on && <View style={[styles.accentBar, { backgroundColor: color }]} />}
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
        {pending ? (
          <Text style={styles.pendingText}>next on</Text>
        ) : (
          <Text style={[styles.count, n === 0 && styles.countZero]}>
            {n}/{lineups.length}
          </Text>
        )}
      </Pressable>
    );
  };

  const applyBtn = (k: number) => {
    const here = onCourtNow === k;
    return (
      <Pressable
        style={[styles.applyBtn, here && styles.applyBtnHere]}
        disabled={here}
        onPress={() => {
          void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
          applyRotationLineup(k);
        }}
      >
        <Text style={[styles.applyText, here && styles.applyTextHere]}>
          {here ? 'On the court now ✓' : k === 0 ? 'Put the starters on' : 'Put this lineup on'}
        </Text>
      </Pressable>
    );
  };

  const pageView = (k: number) => {
    const lineup = lineups[k];
    const court = lineup.map((id) => byId.get(id)).filter((p): p is Player => !!p);
    const bench = match.roster.filter((p) => !lineup.includes(p.id));
    const warn = lineup.length !== size;
    const diff = k > 0 ? waveDiff(match.rotation, k) : null;
    const isLast = k === lineups.length - 1;
    return (
      <ScrollView
        key={k}
        style={{ width }}
        contentContainerStyle={styles.page}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.pageHead}>
          <Text style={styles.pageTitle}>{pageLabel(k)}</Text>
          {k === 0 ? (
            <Pressable style={styles.smallBtn} onPress={useCourt} hitSlop={6}>
              <Text style={styles.smallBtnText}>Use who's on court</Text>
            </Pressable>
          ) : (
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
        {court.length ? court.map((p) => row(p, true, k)) : (
          <Text style={styles.none}>Tap bench players to put them on.</Text>
        )}

        <View style={[styles.capRow, styles.capRowGap]}>
          <Text style={styles.cap}>Bench</Text>
          <Text style={styles.capCount}>
            {pendingIn && lineup.length >= size ? 'now tap who comes off' : lineup.length >= size ? 'tap one, then who they replace' : 'tap to put on'}
          </Text>
        </View>
        {bench.length ? bench.map((p) => row(p, false, k)) : <Text style={styles.none}>Nobody</Text>}

        {applyBtn(k)}
        {isLast && (
          <View style={styles.addRow}>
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
        style={styles.pager}
      >
        {lineups.map((_, k) => pageView(k))}
      </ScrollView>
    </View>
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
  rowPending: { borderColor: theme.live },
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
  pendingText: { color: theme.live, fontSize: 12, fontWeight: '800', textTransform: 'uppercase' },
  applyBtn: {
    marginTop: 10,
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
