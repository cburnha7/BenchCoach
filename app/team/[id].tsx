import React, { useEffect, useState } from 'react';
import {
  Pressable,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import { Stack, useLocalSearchParams } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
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
import { useTeams } from '../../src/store/useTeams';
import { useMatch, onFieldCount } from '../../src/store/useMatch';
import { ourFormations } from '../../src/lib/sports';
import { DEFAULT_COLOR } from '../../src/lib/types';
import { theme, radius, mix, CONTROL_H } from '../../src/lib/theme';

/** Height of the basketball top-row buttons: shorter than CONTROL_H (46). */
const TOP_BTN_H = 38;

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

  // Basketball formation model: an Offense set and a Defense set are two
  // independent picks. Whoever's on offense uses the Offense set; whoever's on
  // defense uses the Defense set. These map onto our index + the opponent's
  // index depending on which side we are.
  const courtMode = match?.courtMode ?? 'full';
  const side = match?.side ?? 'offense';
  const offenseList = ready ? ourFormations(team.sport, team.size, courtMode, 'offense') : [];
  const defenseList = ready ? ourFormations(team.sport, team.size, courtMode, 'defense') : [];
  const offenseIdx =
    side === 'offense' ? match?.formationIdx ?? 0 : match?.opponent.formationIdx ?? 0;
  const defenseIdx =
    side === 'defense' ? match?.formationIdx ?? 0 : match?.opponent.formationIdx ?? 0;
  const setOffenseSet = (i: number) => {
    const m = useMatch.getState().match;
    if (!m) return;
    if (m.side === 'offense') setFormation(i);
    else setOpponentFormation(i);
  };
  const setDefenseSet = (i: number) => {
    const m = useMatch.getState().match;
    if (!m) return;
    if (m.side === 'defense') setFormation(i);
    else setOpponentFormation(i);
  };

  // Basketball: the pre-planned rotation's "Next" bar. Shows the next wave's
  // incoming players; one tap puts that lineup on the court (instant subs).
  // Once every wave has run it offers to start over from Wave 1.
  const rotationBar = (() => {
    if (!ready || !isHoops) return null;
    const { rotation, rotationStep } = match;
    const waves = rotation.lineups.length - 1;
    if (waves <= 0) return null;
    const done = rotationStep >= waves;
    const byId = new Map(match.roster.map((p) => [p.id, p]));
    const first = (id: string) => byId.get(id)?.name.trim().split(/\s+/)[0] ?? '';
    let label: string;
    if (done) {
      label = 'All waves done · tap to start over from Wave 1';
    } else {
      const next = rotation.lineups[rotationStep + 1] ?? [];
      const onCourt = new Set(match.roster.filter((p) => p.onField).map((p) => p.id));
      const incoming = next.filter((id) => !onCourt.has(id)).map(first).filter(Boolean);
      label =
        `Next · Wave ${rotationStep + 2} of ${rotation.lineups.length}` +
        (incoming.length ? ` · ${incoming.join(', ')} in` : ' · already on');
    }
    return (
      <Pressable
        style={({ pressed }) => [styles.nextBar, done && styles.nextBarDone, pressed && styles.pressed]}
        onPress={() => applyRotationLineup(done ? 0 : rotationStep + 1)}
      >
        <Text style={[styles.nextBarText, done && styles.nextBarTextDone]} numberOfLines={1}>
          {label}
        </Text>
      </Pressable>
    );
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
        formations={ourFormations(team.sport, team.size, match.courtMode, match.side)}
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
            {/* Two kinds of control, styled apart on purpose: Roster and Reset
                are raised rectangular BUTTONS (they do something); Opponents,
                Trace and the court segments are flat pill TOGGLES (they hold a
                state, filled when on, with a status dot on the two switches). */}
            <View style={styles.hoopsRow}>
              <Pressable
                style={({ pressed }) => [styles.actionBtn, pressed && styles.pressed]}
                onPress={() => setRosterOpen(true)}
              >
                <Text style={styles.actionText}>Roster ›</Text>
              </Pressable>
              <Pressable
                style={({ pressed }) => [
                  styles.toggle,
                  match.opponent.on && styles.toggleOn,
                  pressed && styles.pressed,
                ]}
                onPress={toggleOpponent}
              >
                <View style={[styles.dot, match.opponent.on && styles.dotOn]} />
                <Text style={[styles.toggleText, match.opponent.on && styles.toggleTextOn]}>
                  Opponents
                </Text>
              </Pressable>
              <Pressable
                style={({ pressed }) => [
                  styles.toggle,
                  trailsOn && styles.toggleOn,
                  pressed && styles.pressed,
                ]}
                onPress={() => setTrailsOn((on) => !on)}
              >
                <View style={[styles.dot, trailsOn && styles.dotOn]} />
                <Text style={[styles.toggleText, trailsOn && styles.toggleTextOn]}>Trace</Text>
              </Pressable>
              <Pressable
                style={({ pressed }) => [styles.actionBtn, pressed && styles.pressed]}
                onPress={resetField}
              >
                <Text style={styles.actionText}>↺ Reset</Text>
              </Pressable>
            </View>

            <View style={styles.hoopsRow}>
              <View style={[styles.segFill, styles.segFillTop]}>
                {(['full', 'half'] as const).map((mode) => {
                  const on = courtMode === mode;
                  return (
                    <Pressable
                      key={mode}
                      style={[styles.segFillBtn, on && styles.segOn]}
                      onPress={() => setCourtMode(mode)}
                    >
                      <Text style={[styles.segText, on && styles.segTextOn]}>
                        {mode === 'full' ? 'Full' : 'Half'}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
              <View style={[styles.segFill, styles.segFillTop]}>
                {(['offense', 'defense'] as const).map((s) => {
                  const on = side === s;
                  return (
                    <Pressable
                      key={s}
                      style={[styles.segFillBtn, on && styles.segOn]}
                      onPress={() => setSide(s)}
                    >
                      <Text style={[styles.segText, on && styles.segTextOn]}>
                        {s === 'offense' ? 'Offense' : 'Defense'}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>

            {rotationBar}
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
      />

      {isHoops ? (
        /* Basketball bottom: just the two formation pickers. Everything else
           (Roster / Opponents / Trace / Reset and the court toggles) sits in the
           two rows above the court; no gear, since nothing would be left in it. */
        ready ? (
          <View style={[styles.hoopsBar, { paddingBottom: insets.bottom + 8 }]}>
            <View style={styles.hoopsRow}>
              <FormationPicker
                fill
                label="OFF"
                formations={offenseList}
                index={offenseIdx}
                onSelect={setOffenseSet}
                title="Offense formation"
              />
              <FormationPicker
                fill
                label="DEF"
                formations={defenseList}
                index={defenseIdx}
                onSelect={setDefenseSet}
                title="Defense formation"
              />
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
  /** Action BUTTON (Roster, Reset): rectangular, raised, bright edge. A touch
   *  shorter than the standard control so the two rows don't eat the court. */
  actionBtn: {
    flex: 1,
    height: TOP_BTN_H,
    borderRadius: radius.md,
    backgroundColor: theme.control,
    borderWidth: 1,
    borderColor: mix(theme.text, 0.45),
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 3 },
    shadowRadius: 6,
    shadowOpacity: 0.4,
    elevation: 4,
  },
  actionText: { color: theme.text, fontWeight: '800', fontSize: 14 },
  /** State TOGGLE (Opponents, Trace): flat pill with a status dot; fills when on. */
  toggle: {
    flex: 1,
    height: TOP_BTN_H,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    borderRadius: radius.pill,
    backgroundColor: theme.surface,
    borderWidth: 1,
    borderColor: theme.border,
  },
  toggleOn: { backgroundColor: theme.text, borderColor: theme.text },
  toggleText: { color: theme.textDim, fontWeight: '700', fontSize: 14 },
  toggleTextOn: { color: theme.bg },
  dot: {
    width: 8,
    height: 8,
    borderRadius: radius.pill,
    borderWidth: 1.5,
    borderColor: theme.textDim,
  },
  dotOn: { backgroundColor: theme.live, borderColor: theme.live },
  /** The court segments are toggles too: same flat pill, same off colours. */
  segFillTop: {
    height: TOP_BTN_H,
    borderRadius: radius.pill,
    backgroundColor: theme.surface,
    borderColor: theme.border,
  },
  /** Basketball board controls below the court. */
  hoopsBar: { paddingHorizontal: 12, paddingTop: 6, gap: 8 },
  hoopsRow: { flexDirection: 'row', gap: 8, alignItems: 'stretch' },
  /** A segmented toggle that fills its half of the row with two equal buttons. */
  segFill: {
    flex: 1,
    flexDirection: 'row',
    height: CONTROL_H,
    borderRadius: radius.md,
    backgroundColor: theme.control,
    borderWidth: 1,
    borderColor: theme.controlBorder,
    overflow: 'hidden',
  },
  segFillBtn: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  /** Rotation "Next" bar above the court, shown while a plan has waves. */
  nextBar: {
    height: TOP_BTN_H,
    borderRadius: radius.md,
    backgroundColor: theme.live,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 12,
  },
  nextBarDone: { backgroundColor: theme.control, borderWidth: 1, borderColor: theme.controlBorder },
  nextBarText: { color: theme.onAccent, fontWeight: '800', fontSize: 14 },
  nextBarTextDone: { color: theme.textDim },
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
