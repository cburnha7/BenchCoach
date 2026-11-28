import React, { useState } from 'react';
import {
  Alert,
  FlatList,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import {
  Gesture,
  GestureDetector,
  GestureHandlerRootView,
} from 'react-native-gesture-handler';
import Animated, {
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import * as Haptics from 'expo-haptics';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ScanSheet } from './ScanSheet';
import { BadgeSheet } from './BadgeSheet';
import { StatsSheet } from './StatsSheet';
import { RotationPlanner } from './RotationPlanner';
import { useMatch } from '../store/useMatch';
import { badgeLabel, formatClock, FOUL_OUT, type Card, type Player } from '../lib/types';
import { theme, radius, mix } from '../lib/theme';

type Props = {
  visible: boolean;
  onClose: () => void;
  teamName: string;
  color: string;
};

// How far a row must travel before the swipe commits, and how far it can go.
const SWIPE_TRIGGER = 76;
const SWIPE_MAX = 128;

/**
 * The squad. Field players sit on top (highlighted), bench below, scratched
 * players last (dimmed) — each group ordered by minutes played, most first.
 * The list is read-only until you tap Edit; the only per-row gesture is a
 * swipe: left to scratch, right to restore.
 */
export function RosterSheet({ visible, onClose, teamName, color }: Props) {
  const insets = useSafeAreaInsets();
  const match = useMatch((s) => s.match);
  // Subscribing to tickCount keeps the minutes live while the clock runs.
  useMatch((s) => s.tickCount);
  const addPlayer = useMatch((s) => s.addPlayer);
  const removePlayer = useMatch((s) => s.removePlayer);
  const toggleScratch = useMatch((s) => s.toggleScratch);
  const clearCard = useMatch((s) => s.clearCard);
  const resetMinutes = useMatch((s) => s.resetMinutes);
  const resetCards = useMatch((s) => s.resetCards);
  const resetFouls = useMatch((s) => s.resetFouls);
  const addFoul = useMatch((s) => s.addFoul);
  const removeFoul = useMatch((s) => s.removeFoul);

  const confirmResetMinutes = () => {
    const hoops = match?.sport === 'basketball';
    Alert.alert(
      'Reset for a new game?',
      hoops
        ? 'Sets every player’s fouls back to 0.'
        : 'Sets every player’s minutes back to 0 and clears all yellow and red cards.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Reset',
          style: 'destructive',
          onPress: () => {
            resetMinutes();
            resetCards();
            if (hoops) resetFouls();
          },
        },
      ]
    );
  };

  const [name, setName] = useState('');
  const [scanning, setScanning] = useState(false);
  const [editing, setEditing] = useState(false);
  // Badge editing renders inside this sheet's modal — a modal presented from
  // the app screen behind this one is silently dropped by iOS.
  const [badgeFor, setBadgeFor] = useState<string | null>(null);
  const [statsOpen, setStatsOpen] = useState(false);
  // Basketball gets a second tab: the pre-planned sub rotation.
  const [tab, setTab] = useState<'squad' | 'rotation'>('squad');

  if (!match) return null;
  const hasRotation = match.sport === 'basketball';
  const showRotation = hasRotation && tab === 'rotation';

  const submit = () => {
    if (!name.trim()) return;
    addPlayer(name);
    setName('');
  };

  const scratchedSet = new Set(match.scratched);
  const mins = (p: Player) => match.minutes[p.id] ?? 0;
  const byMinutesDesc = (a: Player, b: Player) => mins(b) - mins(a);

  // Sent off (red) or scratched players sink to the bottom "out" group.
  const isOut = (p: Player) =>
    scratchedSet.has(p.id) || match.cards[p.id] === 'red';

  // Basketball's Squad list is just the players and their fouls — no court /
  // bench split (the Rotation tab owns lineups). Soccer groups field first.
  const byName = (a: Player, b: Player) => a.name.localeCompare(b.name);
  const field = hasRotation
    ? match.roster.filter((p) => !isOut(p)).sort(byName)
    : match.roster.filter((p) => p.onField && !isOut(p)).sort(byMinutesDesc);
  const bench = hasRotation
    ? []
    : match.roster.filter((p) => !p.onField && !isOut(p)).sort(byMinutesDesc);
  const out = match.roster.filter(isOut).sort(hasRotation ? byName : byMinutesDesc);
  const data = [...field, ...bench, ...out];

  // Ids that start a new group, so we can nudge a little air above them.
  const firstBenchId = bench[0]?.id;
  const firstOutId = out[0]?.id;

  const renderItem = ({ item }: { item: Player }) => {
    const isScratched = scratchedSet.has(item.id);
    const topGap =
      (item.id === firstBenchId && field.length > 0) ||
      (item.id === firstOutId && field.length + bench.length > 0);
    return (
      <RosterRow
        player={item}
        minutes={mins(item)}
        color={color}
        onField={!hasRotation && item.onField && !isOut(item)}
        scratched={isScratched}
        card={match.cards[item.id]}
        // Basketball shows fouls where soccer shows minutes.
        fouls={hasRotation ? match.fouls[item.id] ?? 0 : undefined}
        onFoul={addFoul}
        onUnfoul={removeFoul}
        editing={editing}
        topGap={topGap}
        onEditBadge={setBadgeFor}
        onRemove={removePlayer}
        onToggleScratch={toggleScratch}
        onClearCard={clearCard}
      />
    );
  };

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={onClose}
    >
      {/* Tap the dimmed area outside the sheet to close it. */}
      <Pressable style={styles.scrim} onPress={onClose} />
      <View style={[styles.card, { top: insets.top + 40 }]}>
        {/* RNGH needs its own root inside a Modal for the swipe to register. */}
        <GestureHandlerRootView style={styles.sheet}>
          <View style={styles.grip} />
        <View style={styles.header}>
          <View style={[styles.accent, { backgroundColor: color }]} />
          <View style={styles.headerInner}>
            <Text style={styles.title} numberOfLines={1}>
              {teamName}
            </Text>
            <Text style={styles.headerSub}>
              {match.roster.length} players{hasRotation ? '' : ` · ${field.length} on field`}
            </Text>
          </View>
          <Pressable
            onPress={() => setStatsOpen(true)}
            hitSlop={10}
            style={styles.editBtn}
          >
            <Text style={styles.editText}>Stats</Text>
          </Pressable>
          {!showRotation && (
            <>
              <Pressable
                onPress={() => setEditing((e) => !e)}
                hitSlop={10}
                style={[styles.editBtn, styles.editBtnGap, editing && styles.editBtnOn]}
              >
                <Text style={[styles.editText, editing && styles.editTextOn]}>
                  {editing ? 'Done' : 'Edit'}
                </Text>
              </Pressable>
              <Pressable
                onPress={confirmResetMinutes}
                hitSlop={10}
                style={[styles.editBtn, styles.editBtnGap]}
              >
                <Text style={styles.editText}>Reset</Text>
              </Pressable>
            </>
          )}
        </View>

        {hasRotation && (
          <View style={styles.tabs}>
            {(['squad', 'rotation'] as const).map((t) => {
              const on = tab === t;
              return (
                <Pressable
                  key={t}
                  style={[styles.tabBtn, on && styles.tabOn]}
                  onPress={() => setTab(t)}
                >
                  <Text style={[styles.tabText, on && styles.tabTextOn]}>
                    {t === 'squad' ? 'Squad' : 'Rotation'}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        )}

        {showRotation ? (
          <RotationPlanner color={color} />
        ) : (
        <>
        {editing && (
          <>
            <Pressable style={styles.scanBtn} onPress={() => setScanning(true)}>
              <Text style={styles.scanIcon}>📷</Text>
              <Text style={styles.scanText}>Scan a roster photo</Text>
            </Pressable>

            <View style={styles.addRow}>
              <TextInput
                value={name}
                onChangeText={setName}
                placeholder="Add a player"
                placeholderTextColor={theme.textDim}
                style={styles.input}
                returnKeyType="done"
                onSubmitEditing={submit}
                autoCorrect={false}
              />
              <Pressable
                style={[styles.addBtn, !name.trim() && styles.addBtnOff]}
                onPress={submit}
              >
                <Text style={styles.addText}>Add</Text>
              </Pressable>
            </View>
          </>
        )}

        <FlatList
          data={data}
          keyExtractor={(p) => p.id}
          renderItem={renderItem}
          contentContainerStyle={[
            styles.list,
            { paddingBottom: insets.bottom + 24 },
          ]}
          ListEmptyComponent={
            <View style={styles.empty}>
              <Text style={styles.emptyTitle}>No players yet</Text>
              <Text style={styles.emptyBody}>
                Tap Edit, then add them. The first {match.size} go straight onto
                the field.
              </Text>
            </View>
          }
          ListHeaderComponent={
            match.roster.length > 0 ? (
              <Text style={styles.listCap}>
                {editing
                  ? 'Tap a badge to set a number or emoji · 🗑 removes'
                  : hasRotation
                    ? 'Tap fouls to add one · hold to take one back · swipe to scratch'
                    : 'Swipe left to scratch · right to restore'}
              </Text>
            ) : null
          }
        />
        </>
        )}

        <ScanSheet
          visible={scanning}
          onClose={() => setScanning(false)}
          onImport={(found) => found.forEach((n) => addPlayer(n))}
        />

        <BadgeSheet playerId={badgeFor} onClose={() => setBadgeFor(null)} />

        <StatsSheet
          visible={statsOpen}
          onClose={() => setStatsOpen(false)}
          color={color}
        />
        </GestureHandlerRootView>
      </View>
    </Modal>
  );
}

type RowProps = {
  player: Player;
  minutes: number;
  color: string;
  onField: boolean;
  scratched: boolean;
  card?: Card;
  /** Basketball: fouls this game, shown instead of minutes. */
  fouls?: number;
  onFoul?: (id: string) => void;
  onUnfoul?: (id: string) => void;
  editing: boolean;
  topGap: boolean;
  onEditBadge: (id: string) => void;
  onRemove: (id: string) => void;
  onToggleScratch: (id: string) => void;
  onClearCard: (id: string) => void;
};

function RosterRow({
  player,
  minutes,
  color,
  onField,
  scratched,
  card,
  fouls,
  onFoul,
  onUnfoul,
  editing,
  topGap,
  onEditBadge,
  onRemove,
  onToggleScratch,
  onClearCard,
}: RowProps) {
  const tx = useSharedValue(0);
  const red = card === 'red';
  const dim = scratched || red;

  const commitSwipe = () => {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    onToggleScratch(player.id);
  };

  const pan = Gesture.Pan()
    .enabled(!editing)
    .activeOffsetX([-14, 14])
    .failOffsetY([-12, 12])
    .onChange((e) => {
      const next = tx.value + e.changeX;
      // Only the meaningful direction moves: a scratched row swipes right to
      // restore, an active row swipes left to scratch.
      tx.value = scratched
        ? Math.min(SWIPE_MAX, Math.max(0, next))
        : Math.max(-SWIPE_MAX, Math.min(0, next));
    })
    .onEnd(() => {
      if (Math.abs(tx.value) >= SWIPE_TRIGGER) runOnJS(commitSwipe)();
      tx.value = withTiming(0, { duration: 190 });
    });

  const fgStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: tx.value }],
  }));
  const hintStyle = useAnimatedStyle(() => ({
    opacity: Math.min(1, Math.abs(tx.value) / SWIPE_TRIGGER),
  }));

  return (
    <View style={[styles.rowWrap, topGap && styles.rowGap]}>
      {/* Action revealed under the row as it slides. */}
      <Animated.View
        pointerEvents="none"
        style={[
          styles.rowHint,
          {
            alignItems: scratched ? 'flex-start' : 'flex-end',
            backgroundColor: scratched
              ? mix(theme.live, 0.5)
              : mix(theme.danger, 0.5),
          },
          hintStyle,
        ]}
      >
        <Text style={styles.hintText}>{scratched ? 'Restore' : 'Scratch'}</Text>
      </Animated.View>

      <GestureDetector gesture={pan}>
        <Animated.View
          style={[
            styles.rowFg,
            onField && { backgroundColor: mix(color, 0.86) },
            fgStyle,
          ]}
        >
          {onField && (
            <View style={[styles.accentBar, { backgroundColor: color }]} />
          )}
          <View style={styles.badgeWrap}>
            <Pressable
              onPress={editing ? () => onEditBadge(player.id) : undefined}
              disabled={!editing}
              hitSlop={6}
              style={[
                styles.badge,
                {
                  backgroundColor: onField ? color : theme.surfaceAlt,
                  opacity: dim ? 0.4 : 1,
                },
              ]}
            >
              <Text style={styles.badgeText}>{badgeLabel(player)}</Text>
            </Pressable>
            {/* Edit-mode affordance: tapping the icon opens number/emoji. */}
            {editing && (
              <View style={styles.badgePlus} pointerEvents="none">
                <Text style={styles.badgePlusText}>+</Text>
              </View>
            )}
          </View>

          <Text
            style={[
              styles.name,
              scratched && styles.scratchName,
              red && styles.dimText,
            ]}
            numberOfLines={1}
          >
            {player.name}
          </Text>

          {/* Booking chip; tap to clear it while editing. */}
          {card && (
            <Pressable
              disabled={!editing}
              onPress={editing ? () => onClearCard(player.id) : undefined}
              hitSlop={8}
              style={[
                styles.cardChip,
                { backgroundColor: card === 'red' ? theme.danger : theme.ball },
              ]}
            >
              {editing && <Text style={styles.cardChipX}>×</Text>}
            </Pressable>
          )}

          {editing ? (
            <Pressable
              style={styles.del}
              onPress={() => onRemove(player.id)}
              hitSlop={8}
            >
              <Text style={styles.delText}>🗑</Text>
            </Pressable>
          ) : fouls != null ? (
            <Pressable
              style={[styles.foulChip, fouls >= FOUL_OUT && styles.foulChipOut]}
              onPress={() => {
                void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
                onFoul?.(player.id);
              }}
              onLongPress={() => {
                if (fouls === 0) return;
                void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                onUnfoul?.(player.id);
              }}
              hitSlop={6}
            >
              <Text style={[styles.foulText, fouls >= FOUL_OUT && styles.foulTextOut]}>
                {fouls >= FOUL_OUT ? `${fouls} · OUT` : `${fouls} ${fouls === 1 ? 'foul' : 'fouls'}`}
              </Text>
            </Pressable>
          ) : (
            <Text style={[styles.mins, dim && styles.dim]}>
              {formatClock(minutes)}
            </Text>
          )}
        </Animated.View>
      </GestureDetector>
    </View>
  );
}

const styles = StyleSheet.create({
  scrim: { ...StyleSheet.absoluteFill, backgroundColor: theme.scrim },
  card: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: theme.bg,
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
    overflow: 'hidden',
  },
  grip: {
    alignSelf: 'center',
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: theme.border,
    marginTop: 8,
    marginBottom: 2,
  },
  sheet: { flex: 1, backgroundColor: theme.bg },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingTop: 18,
    paddingBottom: 6,
    paddingRight: 16,
  },
  accent: { width: 5, borderTopRightRadius: 3, borderBottomRightRadius: 3 },
  headerInner: { flex: 1, paddingLeft: 14, paddingRight: 12 },
  title: { color: theme.text, fontSize: 26, fontWeight: '800', letterSpacing: -0.4 },
  headerSub: { color: theme.textDim, fontSize: 13, marginTop: 4, fontWeight: '500' },
  editBtn: {
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: radius.pill,
    backgroundColor: theme.control,
    borderWidth: 1,
    borderColor: theme.controlBorder,
  },
  editBtnGap: { marginLeft: 8 },
  editBtnOn: { backgroundColor: theme.text, borderColor: theme.text },
  editText: { color: theme.text, fontWeight: '700', fontSize: 14 },
  editTextOn: { color: theme.bg },
  tabs: {
    flexDirection: 'row',
    marginHorizontal: 16,
    marginTop: 10,
    height: 38,
    borderRadius: radius.md,
    backgroundColor: theme.control,
    borderWidth: 1,
    borderColor: theme.controlBorder,
    overflow: 'hidden',
  },
  tabBtn: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  tabOn: { backgroundColor: theme.text },
  tabText: { color: theme.text, fontWeight: '800', fontSize: 14 },
  tabTextOn: { color: theme.bg },
  scanBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 9,
    marginHorizontal: 16,
    marginTop: 12,
    paddingVertical: 14,
    borderRadius: radius.lg,
    backgroundColor: theme.control,
    borderWidth: 1,
    borderColor: theme.controlBorder,
  },
  scanIcon: { fontSize: 17 },
  scanText: { color: theme.text, fontWeight: '700', fontSize: 15 },
  addRow: { flexDirection: 'row', gap: 8, paddingHorizontal: 16, paddingVertical: 12 },
  input: {
    flex: 1,
    backgroundColor: theme.control,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: theme.controlBorder,
    paddingHorizontal: 14,
    paddingVertical: 12,
    color: theme.text,
    fontSize: 16,
  },
  addBtn: {
    paddingHorizontal: 22,
    justifyContent: 'center',
    backgroundColor: theme.live,
    borderRadius: radius.md,
  },
  addBtnOff: { backgroundColor: theme.control },
  addText: { color: theme.onAccent, fontWeight: '800', fontSize: 15 },
  list: { paddingHorizontal: 16, paddingTop: 6 },
  listCap: {
    color: theme.textDim,
    fontSize: 11,
    fontWeight: '600',
    letterSpacing: 0.5,
    textTransform: 'uppercase',
    marginBottom: 12,
  },
  rowWrap: {
    borderRadius: radius.md,
    overflow: 'hidden',
    marginBottom: 8,
  },
  rowGap: { marginTop: 14 },
  rowHint: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    bottom: 0,
    flexDirection: 'row',
    justifyContent: 'center',
    paddingHorizontal: 20,
  },
  hintText: {
    color: theme.onAccent,
    fontWeight: '800',
    fontSize: 13,
    letterSpacing: 0.4,
    textTransform: 'uppercase',
  },
  rowFg: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 10,
    paddingLeft: 12,
    paddingRight: 14,
    borderRadius: radius.md,
    backgroundColor: theme.surface,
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
  badgeWrap: { width: 36, height: 36 },
  badge: {
    width: 36,
    height: 36,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeText: { color: theme.onAccent, fontWeight: '800', fontSize: 15 },
  badgePlus: {
    position: 'absolute',
    top: -4,
    right: -4,
    width: 18,
    height: 18,
    borderRadius: radius.pill,
    backgroundColor: theme.textDim,
    borderWidth: 1.5,
    borderColor: theme.bg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgePlusText: {
    color: theme.onAccent,
    fontSize: 13,
    fontWeight: '900',
    lineHeight: 15,
  },
  name: { flex: 1, color: theme.text, fontSize: 16, fontWeight: '600' },
  scratchName: {
    color: theme.textDim,
    textDecorationLine: 'line-through',
  },
  dimText: { color: theme.textDim },
  dim: { opacity: 0.5 },
  cardChip: {
    width: 15,
    height: 20,
    borderRadius: 3,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: 'rgba(0,0,0,0.3)',
  },
  cardChipX: { color: '#000', fontSize: 13, fontWeight: '900', lineHeight: 14 },
  mins: {
    color: theme.text,
    fontSize: 16,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
    minWidth: 48,
    textAlign: 'right',
  },
  foulChip: {
    minWidth: 72,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: radius.pill,
    backgroundColor: theme.control,
    borderWidth: 1,
    borderColor: theme.controlBorder,
    alignItems: 'center',
  },
  foulChipOut: { backgroundColor: theme.danger, borderColor: theme.danger },
  foulText: { color: theme.text, fontWeight: '800', fontSize: 13, fontVariant: ['tabular-nums'] },
  foulTextOut: { color: theme.onAccent },
  del: { paddingHorizontal: 6, paddingVertical: 2 },
  delText: { fontSize: 18 },
  empty: { paddingTop: 50, alignItems: 'center', paddingHorizontal: 20 },
  emptyTitle: { color: theme.text, fontSize: 17, fontWeight: '700' },
  emptyBody: {
    color: theme.textDim,
    fontSize: 14,
    textAlign: 'center',
    marginTop: 6,
    lineHeight: 20,
  },
});
