import React, { useEffect, useState } from 'react';
import {
  Alert,
  Pressable,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import { Stack, useLocalSearchParams } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Haptics from 'expo-haptics';
import { MatchBackdrop } from '../../src/components/MatchBackdrop';
import { Field } from '../../src/components/Field';
import { ClockBar } from '../../src/components/ClockBar';
import { FormationPicker } from '../../src/components/FormationPicker';
import { BoardSettings } from '../../src/components/BoardSettings';
import { ScoreBoard } from '../../src/components/ScoreBoard';
import { GoalSheet } from '../../src/components/GoalSheet';
import { GoalLogSheet } from '../../src/components/GoalLogSheet';
import { ThemScoreSheet } from '../../src/components/ThemScoreSheet';
import { GameSheet } from '../../src/components/GameSheet';
import { RosterSheet } from '../../src/components/RosterSheet';
import { SubSheet } from '../../src/components/SubSheet';
import { SaveSetSheet } from '../../src/components/SaveSetSheet';
import { useTeams } from '../../src/store/useTeams';
import { useMatch, onFieldCount } from '../../src/store/useMatch';
import { ourFormations, oppFormations } from '../../src/lib/sports';
import { DEFAULT_COLOR, FOUL_OUT, isFouledOutLax } from '../../src/lib/types';
import { theme, radius, mix, CONTROL_H } from '../../src/lib/theme';

/** Height of every basketball bar control, both rows. Taller than the
 *  standard CONTROL_H (46): easier to hit on the sideline. */
const BAR_BTN_H = 54;

/**
 * Past this width every control fits on one line, so both bars and the footer
 * collapse into a single row and the field takes the rest of the screen.
 *
 * 740 rather than 700: the bar needs about 715pt for its contents, and an iPad
 * mini in portrait is 744. Anything narrower would wrap.
 */
const WIDE_BREAKPOINT = 740;

export default function TeamScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const wide = width >= WIDE_BREAKPOINT;

  const hydrate = useTeams((s) => s.hydrate);
  const hydrated = useTeams((s) => s.hydrated);
  const team = useTeams((s) => s.teams.find((t) => t.id === id));

  const match = useMatch((s) => s.match);
  const load = useMatch((s) => s.load);
  const unload = useMatch((s) => s.unload);
  const setFormation = useMatch((s) => s.setFormation);
  const setOpponentFormation = useMatch((s) => s.setOpponentFormation);
  const toggleOpponent = useMatch((s) => s.toggleOpponent);
  const applyRotationLineup = useMatch((s) => s.applyRotationLineup);
  const saveCustomSet = useMatch((s) => s.saveCustomSet);
  const overwriteCustomSet = useMatch((s) => s.overwriteCustomSet);
  const deleteCustomSet = useMatch((s) => s.deleteCustomSet);
  const runAllQueued = useMatch((s) => s.runAllQueued);
  const resetPositions = useMatch((s) => s.resetPositions);
  const clearBoard = useMatch((s) => s.clearBoard);
  const resetOpponent = useMatch((s) => s.resetOpponent);
  const setCourtMode = useMatch((s) => s.setCourtMode);
  const setSide = useMatch((s) => s.setSide);

  // Reset the board: every player back to their home spot (where they were
  // before any dragging), the opponent shape back to its mirror, and the
  // passes/run trails wiped.
  const resetField = () => {
    resetPositions();
    clearBoard();
    resetOpponent();
  };

  const [rosterOpen, setRosterOpen] = useState(false);
  const [boardOpen, setBoardOpen] = useState(false);
  const [actionFor, setActionFor] = useState<string | null>(null);
  const [bringOnSlot, setBringOnSlot] = useState<{ x: number; y: number } | null>(
    null
  );
  const [goalOpen, setGoalOpen] = useState(false);
  const [goalLogOpen, setGoalLogOpen] = useState(false);
  const [themOpen, setThemOpen] = useState(false);
  const [gameOpen, setGameOpen] = useState(false);
  const [trailsOn, setTrailsOn] = useState(false);
  const [saveSetOpen, setSaveSetOpen] = useState(false);

  useEffect(() => {
    void hydrate();
  }, [hydrate]);

  useEffect(() => {
    if (!team) return;
    void load(team.id, team.size, team.sport);
    return () => unload();
  }, [team?.id, team?.size, team?.sport, load, unload, team]);

  if (!hydrated) return <View style={styles.screen} />;

  if (!team) {
    return (
      <View style={styles.screen}>
        <Stack.Screen options={{ title: 'Not found' }} />
        <Text style={styles.missing}>That team no longer exists.</Text>
      </View>
    );
  }

  const color = team.color ?? DEFAULT_COLOR;
  // Basketball is a stripped-down tactics board — no clock, no score.
  const isHoops = team.sport === 'basketball';
  const ready = match && match.teamId === team.id;
  const queued = ready ? match.queue.length : 0;
  const boardActive =
    ready && (match.opponent.on || trailsOn || match.arrows.length > 0);

  // Basketball formation model: OUR set for the side we're on, and THEIR set
  // for the opposite side. Flipping sides swaps in what each team was running
  // on that side (the store remembers all four).
  const courtMode = match?.courtMode ?? 'full';
  const side = match?.side ?? 'offense';
  const customSets = match?.customSets ?? [];
  // Save over a saved set with the board as it is — only from the side and
  // court it belongs to, or we'd write the wrong team's spots into it.
  const overwriteSet = (id: string) => {
    const set = customSets.find((c) => c.id === id);
    if (!set) return;
    if (set.side !== side || set.courtMode !== courtMode) {
      Alert.alert(
        `Can't save over "${set.name}" from here`,
        `It's a ${set.side} · ${set.courtMode} court set. Switch to ${set.side} and ${set.courtMode} court, set up the five, then hold it again.`
      );
      return;
    }
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    overwriteCustomSet(id);
  };
  const ourList = ready ? ourFormations(team.sport, team.size, courtMode, side, customSets) : [];
  const theirList = ready ? oppFormations(team.sport, team.size, courtMode, side, customSets) : [];
  const theirSide = side === 'offense' ? 'defense' : 'offense';
  // Phones show the top row as symbols; tablets spell the words out.
  const sym = !wide;

  // Basketball: the pre-planned rotation, shown as two translucent bubbles
  // pinned to the court — Bench (top-left) and Coming off (bottom-left, tap
  // to send the wave). States of the coming-off bubble:
  //   Start · Wave 1   — fresh plan and the floor doesn't match Wave 1 yet
  //   Wave k of N      — tap puts wave k on, swapping everyone who changes
  //   All waves done   — tap to start over from Wave 1
  const rotationBubbles = (() => {
    if (!ready || !isHoops) return null;
    const { rotation, rotationStep } = match;
    const L = rotation.lineups;
    if (L.length === 0 || (L.length === 1 && L[0].length === 0)) return null;
    const byId = new Map(match.roster.map((p) => [p.id, p]));
    const available = (id: string) =>
      byId.has(id) &&
      !match.scratched.includes(id) &&
      match.cards[id] !== 'red' &&
      (match.fouls[id] ?? 0) < FOUL_OUT &&
      !isFouledOutLax(match.penalties[id]);
    const onCourt = new Set(match.roster.filter((p) => p.onField).map((p) => p.id));
    // The floor "matches" a wave when everyone available in it is out there.
    const synced = (ids: string[]) => ids.filter(available).every((id) => onCourt.has(id));

    let target: number;
    let title: string;
    let done = false;
    if (rotationStep === 0 && !synced(L[0])) {
      target = 0;
      title = `Start · Wave 1 of ${L.length}`;
    } else if (rotationStep + 1 < L.length) {
      target = rotationStep + 1;
      title = `Wave ${target + 1} of ${L.length}`;
    } else if (L.length === 1) {
      return null; // one wave, already on the floor
    } else {
      done = true;
      target = 0;
      title = 'All waves done';
    }
    const next = L[target];
    const name = (id: string) => byId.get(id)?.name ?? '';
    const first = (id: string) => name(id).trim().split(/\s+/)[0] ?? '';
    // Only players who can actually go in; scratched / fouled-out are left off.
    const benchActive = match.roster
      .filter((p) => !p.onField && available(p.id))
      .map((p) => first(p.id));
    const offs = [...onCourt].filter((id) => !next.includes(id)).map(name).filter(Boolean);

    // One name per row.
    const bench = (
      <View style={styles.bubble}>
        <Text style={styles.bubbleCap}>Bench</Text>
        {benchActive.length === 0 && <Text style={styles.bubbleNames}>Nobody</Text>}
        {benchActive.map((n) => (
          <Text key={n} style={styles.bubbleNames} numberOfLines={1}>
            {n}
          </Text>
        ))}
      </View>
    );
    const off = (
      <Pressable
        style={({ pressed }) => [styles.bubble, styles.bubbleTap, pressed && styles.bubblePressed]}
        onPress={() => {
          void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
          applyRotationLineup(target);
        }}
      >
        {/* Two short caption lines: the bubble grows down, not across. */}
        <Text style={styles.bubbleCap}>{done ? title : 'Coming off'}</Text>
        {!done && <Text style={styles.bubbleCapSub}>{title}</Text>}
        {done ? (
          <Text style={styles.bubbleNames}>Tap to start over from Wave 1</Text>
        ) : (
          <>
            {offs.length === 0 && (
              <Text style={[styles.bubbleNames, styles.bubbleOff]}>Nobody · tap to send</Text>
            )}
            {offs.map((n) => (
              <Text key={n} style={[styles.bubbleNames, styles.bubbleOff]} numberOfLines={1}>
                {n}
              </Text>
            ))}
          </>
        )}
      </Pressable>
    );
    return { bench, off };
  })();

  // Shared controls, reused between the tablet (one row) and phone layouts.
  const gearBtn = (
    <Pressable
      style={({ pressed }) => [
        styles.gear,
        boardActive && styles.gearOn,
        pressed && styles.pressed,
      ]}
      onPress={() => setBoardOpen(true)}
    >
      <Text style={[styles.gearIcon, boardActive && styles.gearIconOn]}>⚙</Text>
    </Pressable>
  );

  const resetBtn = (
    <Pressable
      style={({ pressed }) => [styles.btn, pressed && styles.pressed]}
      onPress={resetField}
    >
      <Text style={styles.btnText}>Reset</Text>
    </Pressable>
  );

  const rosterButton = (extra: object) => (
    <Pressable
      style={({ pressed }) => [styles.btn, extra, pressed && styles.pressed]}
      onPress={() => setRosterOpen(true)}
    >
      <Text style={styles.btnText}>Roster</Text>
    </Pressable>
  );

  const subsButton = (extra: object) => (
    <Pressable
      style={({ pressed }) => [
        styles.btn,
        extra,
        queued > 0 ? styles.btnAlert : styles.btnOff,
        pressed && styles.pressed,
      ]}
      onPress={runAllQueued}
      disabled={queued === 0}
    >
      <Text
        style={[styles.btnText, queued > 0 ? styles.btnTextAlert : styles.btnTextOff]}
      >
        {queued > 0 ? 'Send Em' : 'No subs'}
      </Text>
    </Pressable>
  );

  const formationPicker = (fill: boolean) =>
    ready ? (
      <FormationPicker
        formations={ourFormations(team.sport, team.size, match.courtMode, match.side, match.customSets)}
        index={match.formationIdx}
        onSelect={setFormation}
        inline={!fill}
        fill={fill}
      />
    ) : null;

  // Basketball-only segmented toggles: full/half court and offense/defense. On
  // the tablet they sit in the middle of the bottom row; on phone, their own strip.
  const segmentControls =
    (team.sport === 'basketball' || team.sport === 'lacrosse') && ready ? (
      <>
        <View style={styles.segment}>
          {(['full', 'half'] as const).map((mode) => {
            const on = match.courtMode === mode;
            return (
              <Pressable
                key={mode}
                style={[styles.segBtn, on && styles.segOn]}
                onPress={() => setCourtMode(mode)}
              >
                <Text style={[styles.segText, on && styles.segTextOn]}>
                  {mode === 'full' ? 'Full' : 'Half'}
                </Text>
              </Pressable>
            );
          })}
        </View>
        <View style={styles.segment}>
          {(['offense', 'defense'] as const).map((s) => {
            const on = match.side === s;
            return (
              <Pressable
                key={s}
                style={[styles.segBtn, on && styles.segOn]}
                onPress={() => setSide(s)}
              >
                <Text style={[styles.segText, on && styles.segTextOn]}>
                  {s === 'offense' ? 'Offense' : 'Defense'}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </>
    ) : null;

  return (
    <View style={styles.screen}>
      <MatchBackdrop />
      {/* Back label defaults to the previous screen's title ("Bench Coach"),
          which competed with the team name. Force the short, quiet "Back".
          gestureEnabled off so the swipe-from-edge back gesture stops
          hijacking player drags near the left edge — use the Back button. */}
      <Stack.Screen
        options={{
          title: team.name,
          headerBackTitle: 'Back',
          gestureEnabled: false,
        }}
      />

      {isHoops ? (
        /* Basketball is a simple play board: no clock or score. Two rows of
           four compact buttons sit above the court:
             Roster | Opponents | Trace | Reset
             Full | Half | Offense | Defense
           Opponents and Trace are on/off toggles (they used to live behind the
           gear). Subs run from the Send Em bar, shown only when some are queued. */
        ready ? (
          <View style={styles.hoopsTop}>
            {/* Top row: Roster (team-coloured, set apart), Trace, Half/Full
                court, Clear, Reset. Trace lights up (white) when on; the court
                button flips its word. Phones get symbols. (Holding a player
                on the court glues their defender to them — see PlayerDisc.) */}
            <View style={styles.hoopsRow}>
              <Pressable
                style={({ pressed }) => [
                  styles.flatBtn,
                  { borderColor: color, backgroundColor: mix(color, 0.22) },
                  pressed && styles.flatPressed,
                ]}
                onPress={() => {
                  void Haptics.selectionAsync();
                  setRosterOpen(true);
                }}
              >
                <Text style={styles.flatText} numberOfLines={1} adjustsFontSizeToFit>
                  {sym ? '≡' : 'Roster'}
                </Text>
              </Pressable>
              <Pressable
                style={({ pressed }) => [
                  styles.flatBtn,
                  trailsOn && styles.flatBtnOn,
                  pressed && (trailsOn ? styles.flatPressedOn : styles.flatPressed),
                ]}
                onPress={() => {
                  void Haptics.selectionAsync();
                  setTrailsOn((on) => !on);
                }}
              >
                <Text
                  style={[styles.flatText, trailsOn ? styles.flatTextOn : styles.flatTextOff]}
                  numberOfLines={1}
                  adjustsFontSizeToFit
                >
                  {sym ? '〰' : 'Trace'}
                </Text>
              </Pressable>
              <Pressable
                style={({ pressed }) => [styles.flatBtn, pressed && styles.flatPressed]}
                onPress={() => {
                  void Haptics.selectionAsync();
                  setCourtMode(courtMode === 'half' ? 'full' : 'half');
                }}
              >
                <Text style={styles.flatText} numberOfLines={1} adjustsFontSizeToFit>
                  {sym
                    ? courtMode === 'half' ? '◧' : '▣'
                    : courtMode === 'half' ? 'Half court' : 'Full court'}
                </Text>
              </Pressable>
              {/* Clear wipes the line work (passes, trails, drawings, shots)
                  and leaves every player where they are; Reset also moves
                  everyone home. */}
              <Pressable
                style={({ pressed }) => [styles.flatBtn, pressed && styles.flatPressed]}
                onPress={() => {
                  void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                  clearBoard();
                }}
              >
                <Text style={styles.flatText} numberOfLines={1} adjustsFontSizeToFit>
                  {sym ? '✕' : 'Clear'}
                </Text>
              </Pressable>
              <Pressable
                style={({ pressed }) => [styles.flatBtn, pressed && styles.flatPressed]}
                onPress={() => {
                  void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
                  resetField();
                }}
              >
                <Text style={styles.flatText} numberOfLines={1} adjustsFontSizeToFit>
                  {sym ? '↺' : 'Reset'}
                </Text>
              </Pressable>
            </View>
          </View>
        ) : null
      ) : wide ? (
        /* Tablet top row: the things that sit on top on phone — the clock and
           the scoreboard — on a single row. */
        <View style={[styles.controls, styles.controlsWide]}>
          <ClockBar inline />
          <View style={styles.spacer} />
          {ready && (
            <ScoreBoard
              inline
              color={color}
              onAddUs={() => setGoalOpen(true)}
              onRemoveUs={() => setGoalLogOpen(true)}
              onAddThem={() => setThemOpen(true)}
              onOpenOverview={() => setGameOpen(true)}
            />
          )}
        </View>
      ) : (
        /* Phone: scoreboard on top, then the clock, above the pitch. */
        <>
          {ready && (
            <ScoreBoard
              color={color}
              onAddUs={() => setGoalOpen(true)}
              onRemoveUs={() => setGoalLogOpen(true)}
              onAddThem={() => setThemOpen(true)}
              onOpenOverview={() => setGameOpen(true)}
            />
          )}
          <ClockBar />
        </>
      )}

      <Field
        color={color}
        trailsOn={trailsOn}
        onPlayerAction={setActionFor}
        onEmptySlot={(x, y) => setBringOnSlot({ x, y })}
        corners={
          rotationBubbles
            ? { topLeft: rotationBubbles.bench, bottomLeft: rotationBubbles.off }
            : undefined
        }
      />

      {isHoops ? (
        /* Basketball bottom: two labelled columns. Ours (the team name):
           Offense/Defense, our formation, ＋. Opponent: their formation and
           a show/hide eye. */
        ready ? (
          <View style={[styles.hoopsBar, { paddingBottom: insets.bottom + 8 }]}>
            <View style={styles.hoopsCols}>
              <View style={styles.hoopsCol}>
                <Text style={styles.colCap} numberOfLines={1}>
                  {team.name}
                </Text>
                <View style={styles.hoopsRow}>
                  <Pressable
                    style={({ pressed }) => [styles.flatBtn, styles.sideBtn, pressed && styles.flatPressed]}
                    onPress={() => {
                      void Haptics.selectionAsync();
                      setSide(side === 'defense' ? 'offense' : 'defense');
                    }}
                  >
                    <Text style={styles.flatText} numberOfLines={1} adjustsFontSizeToFit>
                      {sym ? (side === 'defense' ? 'DEF' : 'OFF') : side === 'defense' ? 'Defense' : 'Offense'}
                    </Text>
                  </Pressable>
                  <FormationPicker
                    fill
                    compact
                    height={BAR_BTN_H}
                    formations={ourList}
                    index={match.formationIdx}
                    onSelect={setFormation}
                    onDeleteSaved={deleteCustomSet}
                    onOverwriteSaved={overwriteSet}
                    title={`Our ${side}`}
                  />
                  {/* Save where the five stand now as a named set. */}
                  <Pressable
                    style={({ pressed }) => [styles.flatBtn, styles.saveSetBtn, pressed && styles.flatPressed]}
                    onPress={() => {
                      void Haptics.selectionAsync();
                      setSaveSetOpen(true);
                    }}
                    hitSlop={4}
                  >
                    <Text style={styles.saveSetText}>＋</Text>
                  </Pressable>
                </View>
              </View>

              <View style={[styles.hoopsCol, styles.hoopsColOpp]}>
                <Text style={styles.colCap} numberOfLines={1}>
                  Opponent
                </Text>
                <View style={styles.hoopsRow}>
                  <FormationPicker
                    fill
                    compact
                    height={BAR_BTN_H}
                    formations={theirList}
                    index={match.opponent.formationIdx}
                    onSelect={setOpponentFormation}
                    onDeleteSaved={deleteCustomSet}
                    onOverwriteSaved={overwriteSet}
                    title={`Their ${theirSide}`}
                  />
                  {/* Show / hide the opponents: lit when they're on the floor. */}
                  <Pressable
                    style={({ pressed }) => [
                      styles.flatBtn,
                      styles.saveSetBtn,
                      match.opponent.on && styles.flatBtnOn,
                      pressed && (match.opponent.on ? styles.flatPressedOn : styles.flatPressed),
                    ]}
                    onPress={() => {
                      void Haptics.selectionAsync();
                      toggleOpponent();
                    }}
                    hitSlop={4}
                  >
                    <Text style={[styles.eyeText, match.opponent.on ? styles.flatTextOn : styles.flatTextOff]}>
                      {match.opponent.on ? '◉' : '○'}
                    </Text>
                  </Pressable>
                </View>
              </View>
            </View>
          </View>
        ) : null
      ) : (
        <>
          {!wide && segmentControls && (
            <View style={styles.courtRow}>{segmentControls}</View>
          )}

          {wide ? (
            /* Tablet bottom row: the things that sit at the bottom on phone —
               formation, gear, reset and the roster/subs actions — on one row. */
            <View style={[styles.footerWide, { paddingBottom: insets.bottom + 8 }]}>
              {formationPicker(false)}
              {gearBtn}
              {resetBtn}
              <View style={styles.spacer} />
              {segmentControls}
              <View style={styles.spacer} />
              {rosterButton(styles.btnWide)}
              {subsButton(styles.btnWide)}
            </View>
          ) : (
            /* Phone: formation/gear/reset, then roster/subs, sit below the pitch. */
            <>
              <View style={styles.controls}>
                {formationPicker(true)}
                {gearBtn}
                {resetBtn}
              </View>
              <View
                style={[
                  styles.footer,
                  styles.footerRow,
                  { paddingBottom: insets.bottom + 8 },
                ]}
              >
                {rosterButton(styles.footerBtn)}
                {subsButton(styles.footerBtn)}
              </View>
            </>
          )}
        </>
      )}

      <BoardSettings
        visible={boardOpen}
        onClose={() => setBoardOpen(false)}
        trailsOn={trailsOn}
        onToggleTrails={setTrailsOn}
      />
      <SaveSetSheet
        visible={saveSetOpen}
        context={`${side === 'defense' ? 'Defense' : 'Offense'} · ${courtMode} court`}
        onClose={() => setSaveSetOpen(false)}
        onSave={saveCustomSet}
      />
      <RosterSheet
        visible={rosterOpen}
        onClose={() => setRosterOpen(false)}
        teamName={team.name}
        color={color}
      />
      <SubSheet
        outId={actionFor}
        slot={bringOnSlot}
        onClose={() => {
          setActionFor(null);
          setBringOnSlot(null);
        }}
        color={color}
      />
      <GoalSheet
        visible={goalOpen}
        onClose={() => setGoalOpen(false)}
        color={color}
      />
      <GoalLogSheet
        visible={goalLogOpen}
        onClose={() => setGoalLogOpen(false)}
        color={color}
      />
      <ThemScoreSheet visible={themOpen} onClose={() => setThemOpen(false)} />
      <GameSheet
        visible={gameOpen}
        onClose={() => setGameOpen(false)}
        teamName={team.name}
        color={color}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: theme.bg },
  missing: { color: theme.textDim, textAlign: 'center', marginTop: 60 },
  controls: {
    flexDirection: 'row',
    alignItems: 'stretch',
    gap: 8,
    paddingHorizontal: 12,
    paddingTop: 8,
    paddingBottom: 6,
  },
  /** Wide layout: clock, formation, gear and actions all on one row. */
  controlsWide: {
    alignItems: 'center',
    backgroundColor: theme.surface,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: theme.border,
    paddingVertical: 8,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowRadius: 12,
    shadowOpacity: 0.4,
    elevation: 6,
  },
  pressed: { opacity: 0.82 },
  /** Basketball court-mode strip below the field. */
  courtRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingTop: 6,
  },
  segment: {
    flexDirection: 'row',
    height: CONTROL_H,
    borderRadius: radius.md,
    backgroundColor: theme.control,
    borderWidth: 1,
    borderColor: theme.controlBorder,
    overflow: 'hidden',
  },
  segBtn: {
    paddingHorizontal: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  segOn: { backgroundColor: theme.text },
  segText: { color: theme.text, fontWeight: '800', fontSize: 15 },
  segTextOn: { color: theme.bg },
  /** Basketball: two rows of four compact buttons above the court. */
  hoopsTop: { paddingHorizontal: 12, paddingTop: 8, gap: 8 },
  /** The one flat button every bar control uses. A touch shorter than the
   *  standard control so the top rows don't eat the court. */
  flatBtn: {
    flex: 1,
    height: BAR_BTN_H,
    borderRadius: radius.md,
    backgroundColor: theme.surface,
    borderWidth: 1,
    borderColor: theme.border,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 8,
  },
  /** Pressed: the button dips and brightens under the finger, so a tap is
   *  felt as well as seen (each tap also fires a light haptic). */
  flatPressed: {
    backgroundColor: theme.control,
    borderColor: theme.controlBorder,
    transform: [{ scale: 0.96 }],
  },
  /** Pressed while lit (white): dim a touch and dip. */
  flatPressedOn: { opacity: 0.8, transform: [{ scale: 0.96 }] },
  /** On state (Opponents, Trace): solid white, dark text. */
  flatBtnOn: { backgroundColor: theme.text, borderColor: theme.text },
  flatText: { color: theme.text, fontWeight: '800', fontSize: 14 },
  flatTextOn: { color: theme.bg },
  flatTextOff: { color: theme.textDim },
  /** Roster and Offense/Defense beside the pickers: a little narrower. */
  sideBtn: { flex: 0.8 },
  /** The ＋ (save set) button at the end of the bottom row: square. */
  saveSetBtn: { flex: 0, width: BAR_BTN_H },
  saveSetText: { color: theme.text, fontSize: 22, fontWeight: '800', marginTop: -2 },
  eyeText: { fontSize: 22, fontWeight: '800', marginTop: -2 },
  /** Bottom bar as two labelled columns: ours (wider) and the opponent's. */
  hoopsCols: { flexDirection: 'row', gap: 14, alignItems: 'flex-end' },
  hoopsCol: { flex: 3, gap: 4 },
  hoopsColOpp: { flex: 2 },
  colCap: {
    color: theme.textDim,
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.7,
    textTransform: 'uppercase',
    marginLeft: 2,
  },
  /** Basketball board controls below the court. */
  hoopsBar: { paddingHorizontal: 12, paddingTop: 6, gap: 8 },
  hoopsRow: { flexDirection: 'row', gap: 8, alignItems: 'stretch' },
  /** Rotation bubbles pinned to the court: mostly transparent so the floor
   *  shows through; the coming-off one is a button. */
  bubble: {
    alignSelf: 'flex-start',
    maxWidth: 210,
    borderRadius: radius.lg,
    backgroundColor: 'rgba(8, 12, 22, 0.5)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.22)',
    paddingHorizontal: 13,
    paddingVertical: 9,
  },
  bubbleTap: { borderColor: 'rgba(52, 181, 106, 0.8)' },
  bubblePressed: { backgroundColor: 'rgba(52, 181, 106, 0.35)', transform: [{ scale: 0.97 }] },
  bubbleCap: {
    color: 'rgba(255, 255, 255, 0.85)',
    fontSize: 11,
    fontWeight: '900',
    letterSpacing: 0.8,
    textTransform: 'uppercase',
    marginBottom: 3,
  },
  bubbleCapSub: {
    color: 'rgba(52, 181, 106, 0.95)',
    fontSize: 10,
    fontWeight: '900',
    letterSpacing: 0.7,
    textTransform: 'uppercase',
    marginTop: -2,
    marginBottom: 4,
  },
  bubbleNames: { color: '#ffffff', fontWeight: '800', fontSize: 16, lineHeight: 21 },
  bubbleOff: { color: '#ffd0d3' },
  gear: {
    width: 54,
    height: CONTROL_H,
    borderRadius: radius.md,
    backgroundColor: theme.control,
    borderWidth: 1,
    borderColor: theme.controlBorder,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 3 },
    shadowRadius: 8,
    shadowOpacity: 0.35,
    elevation: 4,
  },
  gearOn: { backgroundColor: theme.text, borderColor: theme.text },
  gearIcon: { color: theme.textDim, fontSize: 22 },
  gearIconOn: { color: theme.bg },
  footer: { paddingHorizontal: 12, paddingTop: 6 },
  footerRow: { flexDirection: 'row', gap: 8 },
  footerBtn: { flex: 1 },
  /** Wide layout: formation, gear, reset and actions on one row below the pitch. */
  footerWide: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingTop: 8,
    backgroundColor: theme.surface,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: theme.border,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: -4 },
    shadowRadius: 12,
    shadowOpacity: 0.4,
    elevation: 6,
  },
  /**
   * Shorter than before — 44pt tall, which is Apple's minimum target and no
   * more. Every point saved here goes straight to the field.
   */
  btn: {
    height: CONTROL_H,
    paddingHorizontal: 18,
    borderRadius: radius.md,
    backgroundColor: theme.control,
    borderWidth: 1,
    borderColor: theme.controlBorder,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 3 },
    shadowRadius: 8,
    shadowOpacity: 0.35,
    elevation: 5,
  },
  /** Pushes the action buttons to the trailing edge of the wide bar. */
  spacer: { flex: 1 },
  /** On a wide screen these sit inline, so they size to their content. */
  btnWide: { minWidth: 88 },
  btnOff: { opacity: 0.5 },
  btnAlert: {
    backgroundColor: theme.queued,
    borderColor: theme.queued,
    shadowColor: theme.queued,
    shadowOpacity: 0.4,
  },
  btnText: { color: theme.text, fontWeight: '800', fontSize: 15 },
  btnTextOff: { color: theme.textDim },
  btnTextAlert: { color: theme.bg },
  countBox: { alignItems: 'center' },
  count: {
    color: theme.text,
    fontSize: 19,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  countLabel: {
    color: theme.textDim,
    fontSize: 10,
    fontWeight: '600',
    letterSpacing: 0.6,
    textTransform: 'uppercase',
    marginTop: 1,
  },
});
