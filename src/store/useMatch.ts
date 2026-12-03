import { AppState } from 'react-native';
import { create } from 'zustand';
import { storage, matchKey } from './storage';
import { BENCH_Y, type TeamSize } from '../lib/formations';
import { COURT_W, COURT_H, bballDims, bballIsManDefense, bballManFrom, bballRimFor } from '../lib/basketball';
import { LAX_COORD_V } from '../lib/lacrosse';
import { emptyRotation, normalizeRotation, pruneRotation } from '../lib/rotation';
import {
  ourFormations,
  ourSlots,
  ourLabels,
  oppFormations,
  oppSlots,
  type CourtMode,
} from '../lib/sports';
import {
  clamp,
  makeId,
  FOUL_OUT,
  isFouledOutLax,
  type Card,
  type FreeDraw,
  type Ghost,
  type MatchState,
  type PassArrow,
  type Player,
  type CustomSet,
  type CustomSetKind,
  type QueuedSub,
  type RotationPlan,
  type Side,
  type Sport,
} from '../lib/types';

/** Where the opponent's offense stands: their live markers when the shadow
 *  is on, else their set's spots. (Their offense is never "man".) */
const oppOffenseLive = (m: MatchState) =>
  m.opponent.on && m.opponent.pos?.length
    ? m.opponent.pos
    : oppSlots(m.sport, m.size, m.courtMode, m.side, m.opponent.formationIdx, m.customSets);

const ourManDefense = (m: MatchState) =>
  m.sport === 'basketball' && m.side === 'defense' && bballIsManDefense(m.size, m.formationIdx);
const oppManDefense = (m: MatchState, idx: number) =>
  m.sport === 'basketball' && m.side === 'offense' && bballIsManDefense(m.size, idx);

/** The slots of our current formation (offense or defense), for the mode.
 *  Our man defense is derived from where the opponent's offense stands. */
const slotsOf = (m: MatchState) => {
  if (ourManDefense(m)) return bballManFrom(oppOffenseLive(m), bballRimFor(m.courtMode, true));
  return ourSlots(m.sport, m.size, m.courtMode, m.side, m.formationIdx, m.customSets);
};
/** How many formations our side offers for this mode/size. */
const formCount = (m: MatchState) =>
  ourFormations(m.sport, m.size, m.courtMode, m.side, m.customSets).length;
/** Opponent slots (the opposite role) for the active layout. When we're on
 *  offense, the opponent's man defense is derived from where our players
 *  actually stand (pass `roster` for positions not yet committed). */
const oppSlotsOf = (m: MatchState, idx: number, roster: Player[] = m.roster) => {
  if (oppManDefense(m, idx)) {
    const ours = roster.filter((p) => p.onField).map((p) => ({ x: p.x, y: p.y }));
    return bballManFrom(ours, bballRimFor(m.courtMode, false));
  }
  return oppSlots(m.sport, m.size, m.courtMode, m.side, idx, m.customSets);
};
/** How many formations the opponent has for the active layout. */
const oppCount = (m: MatchState) =>
  oppFormations(m.sport, m.size, m.courtMode, m.side, m.customSets).length;

/**
 * The on-court players in position order (1–5): each claims the nearest
 * unclaimed slot of the current formation, the same way the board labels
 * them, so a saved set keeps position 1 where the point was.
 */
const inPositionOrder = (m: MatchState): Player[] => {
  const slots = slotsOf(m);
  const onCourt = m.roster.filter((p) => p.onField);
  const claimed = new Set<number>();
  const withSlot = onCourt.map((p) => {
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
    return { p, slot: best >= 0 ? best : Number.MAX_SAFE_INTEGER };
  });
  return withSlot.sort((a, b) => a.slot - b.slot).map((x) => x.p);
};
/** Put on-field players onto `slots` in order, re-homing them there. */
const placeOnSlots = (roster: Player[], slots: { x: number; y: number }[]) => {
  let i = 0;
  return roster.map((p) => {
    if (!p.onField) return p;
    const s = slots[i];
    i += 1;
    return s ? { ...p, x: s.x, y: s.y, homeX: s.x, homeY: s.y } : p;
  });
};

/** Which way an opponent (defender) retreats when it's hidden under one of our
 *  players: toward its own end. Full court / soccer that's the top; half court
 *  it's toward the hoop it defends (our offense) or the backcourt (our defense). */
const oppEndDir = (m: MatchState) => {
  if (m.sport === 'basketball' && m.courtMode === 'half') {
    return m.side === 'offense' ? { dx: 1, dy: 0 } : { dx: -1, dy: 0 };
  }
  return { dx: 0, dy: -1 };
};

/**
 * Keep opponent markers from hiding under our players: any that overlaps an
 * on-field player is stepped toward its own end until it's clear (or it reaches
 * the boundary). `roster` lets callers pass a freshly re-laid lineup.
 */
const bumpOpponent = (
  m: MatchState,
  oppSlots: { x: number; y: number }[],
  roster: Player[] = m.roster
) => {
  const ours = roster.filter((p) => p.onField);
  if (!ours.length || !oppSlots.length) return oppSlots;
  const { w, h } = m.sport === 'basketball' ? bballDims(m.courtMode) : { w: 600, h: 840 };
  const dir = oppEndDir(m);
  const CLEAR = 46 * 46; // squared centre distance that still counts as covered
  const STEP = 10;
  const PAD = 18;
  const covered = (x: number, y: number) =>
    ours.some((o) => (o.x - x) ** 2 + (o.y - y) ** 2 < CLEAR);
  return oppSlots.map((s) => {
    let x = s.x;
    let y = s.y;
    let guard = 40;
    while (guard-- > 0 && covered(x, y)) {
      const nx = x + dir.dx * STEP;
      const ny = y + dir.dy * STEP;
      if (nx < PAD || nx > w - PAD || ny < PAD || ny > h - PAD) break;
      x = nx;
      y = ny;
    }
    return { x, y };
  });
};

/**
 * Where the opponent markers go for formation `idx`. A man defense sits
 * exactly where it was derived — a step off each of our players — so it must
 * NOT be bumped away from them; zones and offenses get the usual nudge out
 * from under our discs.
 */
const oppPosFor = (m: MatchState, idx: number, roster: Player[] = m.roster) =>
  oppManDefense(m, idx) || ourManDefense(m)
    ? oppSlotsOf(m, idx, roster) // our man defense is derived FROM them: no bump either
    : bumpOpponent(m, oppSlotsOf(m, idx, roster), roster);

/** The five as they stand now, in position order, plus the opponent markers
 *  for a set play — the payload of a saved set. */
const captureSet = (m: MatchState, kind: CustomSetKind) => {
  const ordered = inPositionOrder(m);
  const labels = ourLabels(m.sport, m.size, m.courtMode, m.side, m.formationIdx, m.customSets);
  return {
    slots: ordered.map((p) => ({ x: p.x, y: p.y })),
    labels: ordered.map((_, i) => labels[i] ?? String(i + 1)),
    opponents:
      kind === 'play' && m.opponent.on && m.opponent.pos
        ? m.opponent.pos.map((p) => ({ ...p }))
        : undefined,
  };
};

const TICK_MS = 250;
const SAVE_EVERY_S = 5;
const MAX_DELTA_S = 2;

function emptyMatch(teamId: string, size: TeamSize, sport: Sport): MatchState {
  return {
    teamId,
    sport,
    size,
    roster: [],
    minutes: {},
    score: { us: 0, them: 0 },
    goals: [],
    stats: {},
    cards: {},
    fouls: {},
    penalties: {},
    scratched: [],
    queue: [],
    rotation: emptyRotation(),
    rotationStep: 0,
    customSets: [],
    manLinks: {},
    linkFlash: null,
    formationIdx: 0,
    courtMode: 'full',
    side: 'offense',
    sideMemory: { ourOffense: 0, ourDefense: 0, oppOffense: 0, oppDefense: 0 },
    coordV: LAX_COORD_V,
    halfLen: 25,
    remaining: 25 * 60,
    opponent: { on: false, formationIdx: 0, pos: null, holder: null },
    arrows: [],
    drawings: [],
    shots: [],
    ghosts: [],
    holder: null,
  };
}

/** Evenly space bench players along the bench row below the pitch. */
function benchLayout(roster: Player[]): Player[] {
  const bench = roster.filter((p) => !p.onField);
  const gap = 64;
  const totalW = Math.max(0, (bench.length - 1) * gap);
  const startX = 300 - totalW / 2;
  let i = 0;
  return roster.map((p) => {
    if (p.onField) return p;
    const next = { ...p, x: startX + i * gap, y: BENCH_Y };
    i += 1;
    return next;
  });
}

type MatchStore = {
  match: MatchState | null;
  running: boolean;
  /** Bumped on every tick so subscribed components re-render cheaply. */
  tickCount: number;

  load: (teamId: string, size: TeamSize, sport: Sport) => Promise<void>;
  unload: () => void;
  save: () => Promise<void>;

  startClock: () => void;
  stopClock: () => void;
  resetClock: () => void;
  setHalfLen: (minutes: number) => void;

  addPlayer: (name: string) => void;
  removePlayer: (id: string) => void;
  renamePlayer: (id: string, name: string) => void;
  setJersey: (id: string, jersey: string | undefined) => void;
  setEmoji: (id: string, emoji: string | undefined) => void;
  toggleScratch: (id: string) => void;
  giveCard: (id: string, card: Card) => void;
  clearCard: (id: string) => void;
  addFoul: (id: string) => void;
  removeFoul: (id: string) => void;
  addPenalty: (id: string, seconds: number) => void;
  removePenalty: (id: string) => void;

  bumpScore: (team: 'us' | 'them', delta: number) => void;
  recordGoal: (
    scorerId: string | null,
    assistId: string | null,
    points?: number
  ) => void;
  removeGoal: (goalId: string) => void;
  resetScore: () => void;
  resetStats: () => void;
  resetMinutes: () => void;
  resetCards: () => void;
  resetFouls: () => void;

  movePlayer: (id: string, x: number, y: number) => void;
  setFormation: (idx: number) => void;
  applyFormation: () => void;
  resetPositions: () => void;
  setCourtMode: (mode: CourtMode) => void;
  setSide: (side: Side) => void;

  swap: (outId: string, inId: string) => void;
  swapPositions: (aId: string, bId: string) => void;
  sendToBench: (id: string) => void;
  bringOn: (id: string) => void;
  bringOnAt: (id: string, x: number, y: number) => void;
  queueSub: (outId: string, inId: string) => void;
  dropQueued: (index: number) => void;
  runQueued: (index: number) => void;
  runAllQueued: () => void;

  // Saved sets (basketball)
  /** Save where the five stand now as a named set for the current side/court. */
  saveCustomSet: (name: string, kind: CustomSetKind) => void;
  /** Replace a saved set's positions with where the five stand now. */
  overwriteCustomSet: (id: string) => void;
  deleteCustomSet: (id: string) => void;

  /**
   * Hold a player: glue the nearest opponent marker on the hoop side of them
   * (their defender) to them for as long as the finger stays down. Offense only.
   */
  linkMan: (playerId: string) => number;
  /** Finger lifted: the glue releases. */
  releaseMan: (playerId: string) => void;

  // Pre-planned rotation
  setRotation: (plan: RotationPlan) => void;
  /**
   * Put the plan's lineup #index on the court (0 = starters) and point the
   * rotation at it. Anyone unavailable (scratched, fouled out, sent off) is
   * skipped, and whoever is in their spot stays on.
   */
  applyRotationLineup: (index: number) => void;

  // Tactics layer
  tapForBall: (id: string) => void;
  clearBoard: () => void;
  addGhost: (
    label: string,
    origin: { x: number; y: number },
    to: { x: number; y: number },
    carry: boolean,
    opponent: boolean,
    points?: { x: number; y: number }[]
  ) => void;
  addDrawing: (points: { x: number; y: number }[]) => void;
  toggleShot: (x: number, y: number) => void;
  clearGhosts: () => void;

  // Opponent shadow team
  toggleOpponent: () => void;
  setOpponentFormation: (idx: number) => void;
  moveOpponent: (index: number, x: number, y: number) => void;
  resetOpponent: () => void;
  tapOpponentBall: (index: number) => void;
};

let timer: ReturnType<typeof setInterval> | null = null;
let lastTs = 0;
let saveAccum = 0;

export const useMatch = create<MatchStore>((set, get) => {
  /** Mutate the match immutably and persist. */
  const patch = (fn: (m: MatchState) => MatchState, persist = true) => {
    const current = get().match;
    if (!current) return;
    const next = fn(current);
    set({ match: next });
    if (persist) void storage.write(matchKey(next.teamId), next);
  };

  const stop = () => {
    if (timer) clearInterval(timer);
    timer = null;
    set({ running: false });
  };

  return {
    match: null,
    running: false,
    tickCount: 0,

    load: async (teamId, size, sport) => {
      stop();
      const saved = await storage.read<MatchState>(matchKey(teamId));
      const base = saved ?? emptyMatch(teamId, size, sport);
      // Team size / sport can change on the team record after a match was saved.
      const match: MatchState = {
        ...emptyMatch(teamId, size, sport),
        ...base,
        teamId,
        sport,
        size,
        formationIdx: clamp(
          base.formationIdx ?? 0,
          0,
          Math.max(
            0,
            ourFormations(
              sport,
              size,
              base.courtMode ?? 'full',
              base.side ?? 'offense',
              base.customSets ?? []
            ).length - 1
          )
        ),
        // Basketball subs are instant, so a queue saved by an older build has
        // no button to run it — drop it rather than leave discs ringed.
        queue: sport === 'basketball' ? [] : base.queue ?? [],
        // The tactics board starts clean each session.
        arrows: [],
        ghosts: [],
        drawings: [],
        shots: [],
        holder: null,
      };
      // Backfill minute entries and home spots for older saved players.
      match.roster = match.roster.map((p) => ({
        ...p,
        homeX: p.homeX ?? p.x,
        homeY: p.homeY ?? p.y,
      }));
      // Ball possession is a per-session tactics state, not persisted.
      match.opponent = { ...match.opponent, holder: null };
      // Glue lasts only while a finger is down: never carried across a load.
      match.manLinks = {};
      match.linkFlash = null;
      match.roster.forEach((p) => {
        if (match.minutes[p.id] == null) match.minutes[p.id] = 0;
      });
      // The rotation plan only ever names current players. normalizeRotation
      // also converts a plan saved by the first release (starters + waves).
      match.rotation = pruneRotation(
        normalizeRotation(match.rotation),
        new Set(match.roster.map((p) => p.id))
      );
      match.rotationStep = clamp(match.rotationStep ?? 0, 0, match.rotation.lineups.length - 1);

      // The basketball court moved from the 600x840 pitch space to a true-scale
      // 500x940 court. A match saved by an older build would have on-field
      // players off the new floor — snap them onto the current formation and
      // re-mirror the opponents so nothing loads off-court.
      if (sport === 'basketball') {
        const slots = slotsOf(match);
        const stale = match.roster.some(
          (p) => p.onField && (p.x > COURT_W || p.y > COURT_H)
        );
        if (stale && slots.length) {
          match.roster = placeOnSlots(match.roster, slots);
          if (match.opponent.pos) {
            match.opponent = {
              ...match.opponent,
              pos: oppSlotsOf(match, match.opponent.formationIdx),
            };
          }
        }
      }

      // Lacrosse geometry changed to true 600x1100 scale; re-lay older matches
      // onto the current formation.
      if (sport === 'lacrosse' && (base.coordV ?? 0) < LAX_COORD_V) {
        const slots = slotsOf(match);
        if (slots.length) {
          match.roster = placeOnSlots(match.roster, slots);
          if (match.opponent.pos) {
            match.opponent = {
              ...match.opponent,
              pos: oppSlotsOf(match, match.opponent.formationIdx),
            };
          }
        }
      }
      match.coordV = LAX_COORD_V;

      set({ match, running: false, tickCount: 0 });
    },

    unload: () => {
      // Flush the exact current state before dropping it from memory, so the
      // lineup is safe even if the last mutation's write hadn't landed yet.
      const m = get().match;
      if (m) void storage.write(matchKey(m.teamId), m);
      stop();
      set({ match: null });
    },

    save: async () => {
      const m = get().match;
      if (m) await storage.write(matchKey(m.teamId), m);
    },

    startClock: () => {
      const m = get().match;
      if (!m || get().running || m.remaining <= 0) return;
      lastTs = Date.now();
      saveAccum = 0;
      set({ running: true });
      timer = setInterval(() => {
        const state = get();
        const cur = state.match;
        if (!cur) return;
        const now = Date.now();
        let delta = (now - lastTs) / 1000;
        lastTs = now;
        if (delta < 0) delta = 0;
        if (delta > MAX_DELTA_S) delta = MAX_DELTA_S;

        const minutes = { ...cur.minutes };
        cur.roster.forEach((p) => {
          if (p.onField && !cur.scratched.includes(p.id)) {
            minutes[p.id] = (minutes[p.id] ?? 0) + delta;
          }
        });
        const remaining = Math.max(0, cur.remaining - delta);
        const next: MatchState = { ...cur, minutes, remaining };
        set({ match: next, tickCount: state.tickCount + 1 });

        saveAccum += delta;
        if (saveAccum >= SAVE_EVERY_S) {
          saveAccum = 0;
          void storage.write(matchKey(next.teamId), next);
        }
        if (remaining <= 0) {
          stop();
          void storage.write(matchKey(next.teamId), next);
        }
      }, TICK_MS);
    },

    stopClock: () => {
      stop();
      void get().save();
    },

    resetClock: () => {
      stop();
      patch((m) => ({ ...m, remaining: m.halfLen * 60 }));
    },

    setHalfLen: (minutes) => {
      if (get().running) return;
      patch((m) => {
        const halfLen = clamp(minutes, 5, 45);
        return { ...m, halfLen, remaining: halfLen * 60 };
      });
    },

    addPlayer: (name) => {
      const trimmed = name.trim();
      if (!trimmed) return;
      patch((m) => {
        const onField = m.roster.filter((p) => p.onField);
        const goOn = onField.length < m.size;
        // Starters drop straight into the next open formation slot rather than
        // stacking at centre — loading a roster fills the shape in order.
        let x = 300;
        let y = BENCH_Y;
        if (goOn) {
          const slots = slotsOf(m);
          const taken = onField.map((p) => `${p.x},${p.y}`);
          const free =
            slots.find((s) => !taken.includes(`${s.x},${s.y}`)) ??
            ({ x: 300, y: 400 } as const);
          x = free.x;
          y = free.y;
        }
        const player: Player = {
          id: makeId('p'),
          name: trimmed,
          onField: goOn,
          x,
          y,
          homeX: x,
          homeY: y,
        };
        const roster = benchLayout([...m.roster, player]);
        return {
          ...m,
          roster,
          minutes: { ...m.minutes, [player.id]: m.minutes[player.id] ?? 0 },
        };
      });
    },

    removePlayer: (id) => {
      patch((m) => {
        const minutes = { ...m.minutes };
        delete minutes[id];
        const stats = { ...m.stats };
        delete stats[id];
        const cards = { ...m.cards };
        delete cards[id];
        const fouls = { ...m.fouls };
        delete fouls[id];
        const penalties = { ...m.penalties };
        delete penalties[id];
        return {
          ...m,
          roster: benchLayout(m.roster.filter((p) => p.id !== id)),
          minutes,
          stats,
          cards,
          fouls,
          penalties,
          scratched: m.scratched.filter((s) => s !== id),
          queue: m.queue.filter((q) => q.out !== id && q.in !== id),
          rotation: pruneRotation(
            m.rotation,
            new Set(m.roster.filter((p) => p.id !== id).map((p) => p.id))
          ),
          manLinks: Object.fromEntries(
            Object.entries(m.manLinks ?? {}).filter(([pid]) => pid !== id)
          ),
        };
      });
    },

    renamePlayer: (id, name) => {
      const trimmed = name.trim();
      if (!trimmed) return;
      patch((m) => ({
        ...m,
        roster: m.roster.map((p) => (p.id === id ? { ...p, name: trimmed } : p)),
      }));
    },

    setJersey: (id, jersey) => {
      patch((m) => ({
        ...m,
        roster: m.roster.map((p) =>
          p.id === id ? { ...p, jersey: jersey || undefined } : p
        ),
      }));
    },

    setEmoji: (id, emoji) => {
      // Emoji and jersey coexist: the emoji wins on the badge, the number is
      // kept as the fallback for when the emoji is later cleared, and it still
      // identifies the player elsewhere. Priority lives in `badgeLabel`.
      patch((m) => ({
        ...m,
        roster: m.roster.map((p) =>
          p.id === id ? { ...p, emoji: emoji || undefined } : p
        ),
      }));
    },

    toggleScratch: (id) => {
      patch((m) => {
        if (m.scratched.includes(id)) {
          // Un-scratch: available again; they sit on the bench.
          return { ...m, scratched: m.scratched.filter((s) => s !== id) };
        }
        // Scratch: mark them and vacate their spot if they were on the field,
        // leaving an open (fillable) slot.
        const player = m.roster.find((p) => p.id === id);
        const scratched = [...m.scratched, id];
        if (!player?.onField) return { ...m, scratched };
        return {
          ...m,
          scratched,
          holder: m.holder === id ? null : m.holder,
          roster: benchLayout(
            m.roster.map((p) => (p.id === id ? { ...p, onField: false } : p))
          ),
          queue: m.queue.filter((q) => q.out !== id && q.in !== id),
        };
      });
    },

    giveCard: (id, card) => {
      patch((m) => {
        const cards = { ...m.cards, [id]: card };
        if (card !== 'red') return { ...m, cards };
        // Red: off for good. Bench them and drop any queued sub they're in.
        return {
          ...m,
          cards,
          roster: benchLayout(
            m.roster.map((p) => (p.id === id ? { ...p, onField: false } : p))
          ),
          queue: m.queue.filter((q) => q.out !== id && q.in !== id),
        };
      });
    },

    clearCard: (id) => {
      patch((m) => {
        const cards = { ...m.cards };
        delete cards[id];
        return { ...m, cards };
      });
    },

    /** Add a foul (basketball). Fouling out benches the player for good. */
    addFoul: (id) => {
      patch((m) => {
        const n = (m.fouls[id] ?? 0) + 1;
        const fouls = { ...m.fouls, [id]: n };
        if (n < FOUL_OUT) return { ...m, fouls };
        // Fouled out: off for good, like a red — bench and drop any queued sub.
        return {
          ...m,
          fouls,
          holder: m.holder === id ? null : m.holder,
          roster: benchLayout(
            m.roster.map((p) => (p.id === id ? { ...p, onField: false } : p))
          ),
          queue: m.queue.filter((q) => q.out !== id && q.in !== id),
        };
      });
    },

    removeFoul: (id) => {
      patch((m) => {
        const n = Math.max(0, (m.fouls[id] ?? 0) - 1);
        const fouls = { ...m.fouls };
        if (n === 0) delete fouls[id];
        else fouls[id] = n;
        return { ...m, fouls };
      });
    },

    /** Give a lacrosse penalty of `seconds`. Fouling out benches the player. */
    addPenalty: (id, seconds) => {
      patch((m) => {
        const list = [...(m.penalties[id] ?? []), seconds];
        const penalties = { ...m.penalties, [id]: list };
        if (!isFouledOutLax(list)) return { ...m, penalties };
        return {
          ...m,
          penalties,
          holder: m.holder === id ? null : m.holder,
          roster: benchLayout(
            m.roster.map((p) => (p.id === id ? { ...p, onField: false } : p))
          ),
          queue: m.queue.filter((q) => q.out !== id && q.in !== id),
        };
      });
    },

    removePenalty: (id) => {
      patch((m) => {
        const list = (m.penalties[id] ?? []).slice(0, -1);
        const penalties = { ...m.penalties };
        if (list.length === 0) delete penalties[id];
        else penalties[id] = list;
        return { ...m, penalties };
      });
    },

    bumpScore: (team, delta) => {
      patch((m) => ({
        ...m,
        score: { ...m.score, [team]: Math.max(0, m.score[team] + delta) },
      }));
    },

    recordGoal: (scorerId, assistId, points = 1) => {
      patch((m) => {
        const stats = { ...m.stats };
        if (scorerId) {
          const s = stats[scorerId] ?? { g: 0, a: 0, pts: 0 };
          stats[scorerId] = { g: s.g + 1, a: s.a, pts: (s.pts ?? 0) + points };
        }
        if (assistId && assistId !== scorerId) {
          const a = stats[assistId] ?? { g: 0, a: 0, pts: 0 };
          stats[assistId] = { g: a.g, a: a.a + 1, pts: a.pts ?? 0 };
        }
        const goal = { id: makeId('goal'), scorerId, assistId, points };
        return {
          ...m,
          score: { ...m.score, us: m.score.us + points },
          goals: [...m.goals, goal],
          stats,
        };
      });
    },

    removeGoal: (goalId) => {
      patch((m) => {
        const goal = m.goals.find((g) => g.id === goalId);
        if (!goal) return m;
        const points = goal.points ?? 1;
        const stats = { ...m.stats };
        if (goal.scorerId && stats[goal.scorerId]) {
          const s = stats[goal.scorerId];
          stats[goal.scorerId] = {
            g: Math.max(0, s.g - 1),
            a: s.a,
            pts: Math.max(0, (s.pts ?? 0) - points),
          };
        }
        if (goal.assistId && goal.assistId !== goal.scorerId && stats[goal.assistId]) {
          const a = stats[goal.assistId];
          stats[goal.assistId] = { g: a.g, a: Math.max(0, a.a - 1), pts: a.pts ?? 0 };
        }
        return {
          ...m,
          score: { ...m.score, us: Math.max(0, m.score.us - points) },
          goals: m.goals.filter((g) => g.id !== goalId),
          stats,
        };
      });
    },

    resetScore: () => {
      // A new game: clear the score, the goal log, and this game's bookings/fouls.
      patch((m) => ({
        ...m,
        score: { us: 0, them: 0 },
        goals: [],
        cards: {},
        fouls: {},
        penalties: {},
      }));
    },

    resetStats: () => {
      patch((m) => ({ ...m, stats: {} }));
    },

    resetMinutes: () => {
      patch((m) => ({
        ...m,
        minutes: Object.fromEntries(m.roster.map((p) => [p.id, 0])),
      }));
    },

    resetCards: () => {
      patch((m) => ({ ...m, cards: {} }));
    },

    resetFouls: () => {
      patch((m) => ({ ...m, fouls: {} }));
    },

    movePlayer: (id, x, y) => {
      patch((m) => ({
        ...m,
        roster: m.roster.map((p) => (p.id === id ? { ...p, x, y } : p)),
      }));
    },

    setFormation: (idx) => {
      patch((m) => ({
        ...m,
        formationIdx: clamp(idx, 0, Math.max(0, formCount(m) - 1)),
      }));
      get().applyFormation();
      // A saved set play remembers the opponent markers it was drawn against.
      const m = get().match;
      if (!m || !m.opponent.on) return;
      const chosen = ourFormations(m.sport, m.size, m.courtMode, m.side, m.customSets)[
        m.formationIdx
      ];
      const saved = chosen?.id ? m.customSets.find((c) => c.id === chosen.id) : undefined;
      if (saved?.opponents?.length) {
        patch((mm) => ({
          ...mm,
          opponent: { ...mm.opponent, pos: saved.opponents!.map((p) => ({ ...p })) },
        }));
      }
      // A man defense always re-forms on wherever our players now stand,
      // whatever a saved play remembered.
      patch((mm) =>
        oppManDefense(mm, mm.opponent.formationIdx)
          ? { ...mm, opponent: { ...mm.opponent, pos: oppPosFor(mm, mm.opponent.formationIdx) } }
          : mm
      );
    },

    // ---------------- saved sets ----------------

    saveCustomSet: (name, kind) => {
      patch((m) => {
        const set: CustomSet = {
          id: makeId('set'),
          name,
          kind,
          side: m.side,
          courtMode: m.courtMode,
          ...captureSet(m, kind),
        };
        const next = { ...m, customSets: [...m.customSets, set] };
        // Select the new set: it's where the players already are.
        const list = ourFormations(next.sport, next.size, next.courtMode, next.side, next.customSets);
        const idx = list.findIndex((f) => f.id === set.id);
        return { ...next, formationIdx: idx >= 0 ? idx : next.formationIdx };
      });
    },

    overwriteCustomSet: (id) => {
      patch((m) => {
        const set = m.customSets.find((c) => c.id === id);
        // Only from the side and court the set belongs to — otherwise we'd
        // be writing, say, defensive spots into an offense set.
        if (!set || set.side !== m.side || set.courtMode !== m.courtMode) return m;
        const updated: CustomSet = { ...set, ...captureSet(m, set.kind) };
        const next = {
          ...m,
          customSets: m.customSets.map((c) => (c.id === id ? updated : c)),
        };
        const list = ourFormations(next.sport, next.size, next.courtMode, next.side, next.customSets);
        const idx = list.findIndex((f) => f.id === id);
        return { ...next, formationIdx: idx >= 0 ? idx : next.formationIdx };
      });
    },

    releaseMan: (playerId) => {
      patch((m) => {
        if (m.manLinks?.[playerId] == null) return m;
        const links = { ...m.manLinks };
        delete links[playerId];
        return { ...m, manLinks: links, linkFlash: null };
      }, false);
    },

    linkMan: (playerId) => {
      let chosen = -1;
      patch((m) => {
        if (m.sport !== 'basketball' || m.side !== 'offense') return m;
        const links = { ...m.manLinks };
        const me = m.roster.find((p) => p.id === playerId);
        const markers = m.opponent.on ? m.opponent.pos ?? [] : [];
        if (!me || !markers.length) return m;
        // Nearest marker, strongly preferring one between the player and the
        // hoop (the man guarding them), so a stray zone defender behind them
        // isn't picked over the one in their face.
        const rim = bballRimFor(m.courtMode, false);
        const hx = rim.x - me.x;
        const hy = rim.y - me.y;
        const hd = Math.hypot(hx, hy) || 1;
        let best = -1;
        let bestScore = Infinity;
        markers.forEach((o, j) => {
          const vx = o.x - me.x;
          const vy = o.y - me.y;
          const d = Math.hypot(vx, vy) || 1;
          const cos = (vx * hx + vy * hy) / (d * hd);
          const score = d * (cos > 0.3 ? 1 : 2.5);
          if (score < bestScore) {
            bestScore = score;
            best = j;
          }
        });
        if (best < 0) return m;
        // One defender per player: steal it from anyone else holding it.
        Object.keys(links).forEach((pid) => {
          if (links[pid] === best) delete links[pid];
        });
        links[playerId] = best;
        chosen = best;
        return {
          ...m,
          manLinks: links,
          linkFlash: { index: best, n: (m.linkFlash?.n ?? 0) + 1 },
        };
      }, false);
      return chosen;
    },

    deleteCustomSet: (id) => {
      patch((m) => {
        const current = ourFormations(m.sport, m.size, m.courtMode, m.side, m.customSets)[m.formationIdx];
        const next = { ...m, customSets: m.customSets.filter((c) => c.id !== id) };
        const list = ourFormations(next.sport, next.size, next.courtMode, next.side, next.customSets);
        // Keep the same selection by identity; fall back to the first set.
        const keep = current?.id ? list.findIndex((f) => f.id === current.id) : m.formationIdx;
        next.formationIdx = clamp(keep >= 0 ? keep : 0, 0, Math.max(0, list.length - 1));
        next.opponent = {
          ...next.opponent,
          formationIdx: clamp(next.opponent.formationIdx, 0, Math.max(0, oppCount(next) - 1)),
        };
        return next;
      });
    },

    applyFormation: () => {
      // Picking a formation defines the home layout: on-field players take the
      // slots in order and those become their Reset positions.
      patch((m) => {
        const slots = slotsOf(m);
        let i = 0;
        const roster = m.roster.map((p) => {
          if (!p.onField) return p;
          const slot = slots[i];
          i += 1;
          return slot
            ? { ...p, x: slot.x, y: slot.y, homeX: slot.x, homeY: slot.y }
            : p;
        });
        return { ...m, roster };
      });
    },

    /**
     * Put every on-field player back on their home spot (pre-drag). Safety:
     * if two would land on the same spot, the extra is moved to a free
     * formation slot (and that becomes its home) so nobody ever stacks.
     */
    resetPositions: () => {
      patch((m) => {
        const slots = slotsOf(m);
        // A man defense has no fixed home: on Reset it re-forms on the
        // opponent's current positions and those become the new homes.
        if (ourManDefense(m)) return { ...m, roster: placeOnSlots(m.roster, slots) };
        const CLOSE = 24 * 24; // squared distance that counts as "same spot"
        const placed: { x: number; y: number }[] = [];
        const near = (x: number, y: number) =>
          placed.some((q) => (q.x - x) ** 2 + (q.y - y) ** 2 < CLOSE);

        const roster = m.roster.map((p) => {
          if (!p.onField) return p;
          const hx = p.homeX ?? p.x;
          const hy = p.homeY ?? p.y;
          if (!near(hx, hy)) {
            placed.push({ x: hx, y: hy });
            return { ...p, x: hx, y: hy };
          }
          // Collision — relocate to a free formation slot and re-home there.
          const free = slots.find((s) => !near(s.x, s.y));
          if (free) {
            placed.push({ x: free.x, y: free.y });
            return { ...p, x: free.x, y: free.y, homeX: free.x, homeY: free.y };
          }
          // No slot free (shouldn't happen) — nudge sideways so it's visible.
          const nx = hx + 55;
          placed.push({ x: nx, y: hy });
          return { ...p, x: nx, y: hy, homeX: nx, homeY: hy };
        });
        return { ...m, roster };
      });
    },

    /**
     * Switch between full and half court (basketball). The coordinate space
     * changes, so on-field players are re-laid onto the mode's formation and
     * the opponents re-derived; the board is wiped.
     */
    setCourtMode: (mode) => {
      patch((m) => {
        if (mode === m.courtMode) return m;
        const next = { ...m, courtMode: mode };
        next.formationIdx = clamp(m.formationIdx, 0, Math.max(0, formCount(next) - 1));
        const oppIdx = clamp(m.opponent.formationIdx, 0, Math.max(0, oppCount(next) - 1));
        const roster = benchLayout(placeOnSlots(m.roster, slotsOf(next)));
        return {
          ...next,
          roster,
          opponent: {
            ...m.opponent,
            formationIdx: oppIdx,
            pos: m.opponent.pos ? oppPosFor(next, oppIdx, roster) : m.opponent.pos,
            holder: null,
          },
          arrows: [],
          ghosts: [],
          drawings: [],
          shots: [],
          holder: null,
        };
      });
    },

    /** Show our offense or our defense; the opponent takes the opposite role. */
    setSide: (side) => {
      patch((m) => {
        if (side === m.side) return m;
        // Remember what each team ran on the side we're leaving, and bring
        // back what each ran on the side we're entering.
        const mem = { ...(m.sideMemory ?? { ourOffense: 0, ourDefense: 0, oppOffense: 0, oppDefense: 0 }) };
        if (m.side === 'offense') {
          mem.ourOffense = m.formationIdx;
          mem.oppDefense = m.opponent.formationIdx;
        } else {
          mem.ourDefense = m.formationIdx;
          mem.oppOffense = m.opponent.formationIdx;
        }
        const next = { ...m, side, sideMemory: mem };
        const wantOurs = side === 'offense' ? mem.ourOffense : mem.ourDefense;
        const wantOpp = side === 'offense' ? mem.oppDefense : mem.oppOffense;
        next.formationIdx = clamp(wantOurs, 0, Math.max(0, formCount(next) - 1));
        const oppIdx = clamp(wantOpp, 0, Math.max(0, oppCount(next) - 1));
        const roster = placeOnSlots(m.roster, slotsOf(next));
        return {
          ...next,
          roster,
          opponent: {
            ...m.opponent,
            formationIdx: oppIdx,
            pos: m.opponent.pos ? oppPosFor(next, oppIdx, roster) : m.opponent.pos,
            holder: null,
          },
          arrows: [],
          ghosts: [],
          drawings: [],
          shots: [],
          holder: null,
        };
      });
    },

    swap: (outId, inId) => {
      patch((m) => {
        const out = m.roster.find((p) => p.id === outId);
        const incoming = m.roster.find((p) => p.id === inId);
        if (!out || !incoming) return m;
        // The incoming player takes the outgoing player's home spot (where they
        // started, before any dragging) — both their live and home position.
        const hx = out.homeX ?? out.x;
        const hy = out.homeY ?? out.y;
        const roster = m.roster.map((p) => {
          if (p.id === outId) return { ...p, onField: false };
          if (p.id === inId)
            return { ...p, x: hx, y: hy, homeX: hx, homeY: hy, onField: true };
          return p;
        });
        return { ...m, roster: benchLayout(roster) };
      });
    },

    /**
     * Two on-field players trade places — both their live position and their
     * home spot — so Reset sends them to the swapped spots. Uses home (the
     * pre-drag position), so a player dragged onto another lands cleanly.
     */
    swapPositions: (aId, bId) => {
      patch((m) => {
        const a = m.roster.find((p) => p.id === aId);
        const b = m.roster.find((p) => p.id === bId);
        if (!a || !b) return m;
        const ah = { x: a.homeX ?? a.x, y: a.homeY ?? a.y };
        const bh = { x: b.homeX ?? b.x, y: b.homeY ?? b.y };
        return {
          ...m,
          roster: m.roster.map((p) => {
            if (p.id === aId)
              return { ...p, x: bh.x, y: bh.y, homeX: bh.x, homeY: bh.y };
            if (p.id === bId)
              return { ...p, x: ah.x, y: ah.y, homeX: ah.x, homeY: ah.y };
            return p;
          }),
        };
      });
    },

    sendToBench: (id) => {
      patch((m) => ({
        ...m,
        roster: benchLayout(
          m.roster.map((p) => (p.id === id ? { ...p, onField: false } : p))
        ),
      }));
    },

    bringOn: (id) => {
      patch((m) => {
        const onFieldCount = m.roster.filter((p) => p.onField).length;
        if (onFieldCount >= fieldCap(m)) return m;
        const slots = slotsOf(m);
        const taken = m.roster
          .filter((p) => p.onField)
          .map((p) => `${p.x},${p.y}`);
        const free =
          slots.find((s) => !taken.includes(`${s.x},${s.y}`)) ??
          ({ x: 300, y: 400 } as const);
        return {
          ...m,
          roster: benchLayout(
            m.roster.map((p) =>
              p.id === id
                ? { ...p, onField: true, x: free.x, y: free.y, homeX: free.x, homeY: free.y }
                : p
            )
          ),
        };
      });
    },

    /** Bring a bench player straight onto a specific open spot on the pitch. */
    bringOnAt: (id, x, y) => {
      patch((m) => {
        const onFieldCount = m.roster.filter((p) => p.onField).length;
        if (onFieldCount >= fieldCap(m)) return m;
        return {
          ...m,
          roster: benchLayout(
            m.roster.map((p) =>
              p.id === id
                ? { ...p, onField: true, x, y, homeX: x, homeY: y }
                : p
            )
          ),
        };
      });
    },

    queueSub: (outId, inId) => {
      patch((m) => {
        const exists = m.queue.some(
          (q) => q.out === outId || q.in === inId || q.out === inId || q.in === outId
        );
        if (exists) return m;
        const entry: QueuedSub = { out: outId, in: inId };
        return { ...m, queue: [...m.queue, entry] };
      });
    },

    dropQueued: (index) => {
      patch((m) => ({
        ...m,
        queue: m.queue.filter((_, i) => i !== index),
      }));
    },

    runQueued: (index) => {
      const m = get().match;
      if (!m) return;
      const q = m.queue[index];
      if (!q) return;
      const out = m.roster.find((p) => p.id === q.out);
      const incoming = m.roster.find((p) => p.id === q.in);
      const valid =
        out &&
        incoming &&
        out.onField &&
        !incoming.onField &&
        !m.scratched.includes(q.out) &&
        !m.scratched.includes(q.in);

      get().dropQueued(index);
      if (valid) get().swap(q.out, q.in);
    },

    runAllQueued: () => {
      const m = get().match;
      if (!m) return;
      // Run from the front repeatedly; each run mutates the queue.
      let guard = m.queue.length;
      while (get().match!.queue.length > 0 && guard-- > 0) {
        get().runQueued(0);
      }
    },

    // ---------------- pre-planned rotation ----------------

    setRotation: (rotation) => {
      patch((m) => ({
        ...m,
        rotation,
        rotationStep: clamp(m.rotationStep, 0, rotation.lineups.length - 1),
      }));
    },

    applyRotationLineup: (index) => {
      const m = get().match;
      if (!m) return;
      const target = m.rotation.lineups[index];
      if (!target) return;
      const onRoster = new Set(m.roster.map((p) => p.id));
      const available = (id: string) =>
        onRoster.has(id) &&
        !m.scratched.includes(id) &&
        m.cards[id] !== 'red' &&
        (m.fouls[id] ?? 0) < FOUL_OUT &&
        !isFouledOutLax(m.penalties[id]);
      const onCourt = m.roster.filter((p) => p.onField).map((p) => p.id);
      const outs = onCourt.filter((id) => !target.includes(id));
      const ins = target.filter((id) => !onCourt.includes(id) && available(id));

      // Pair them up in order: each incoming player takes the spot of one
      // going off. Works whatever happened in between (hand subs, fouls).
      const n = Math.min(outs.length, ins.length);
      for (let i = 0; i < n; i++) get().swap(outs[i], ins[i]);
      // Short-handed court (someone fouled out earlier): fill open spots.
      ins.slice(n).forEach((id) => get().bringOn(id));
      // Nobody else moves: each incoming player took the spot of the player
      // they replaced, and the coach arranges positions by hand.
      patch((mm) => ({ ...mm, rotationStep: index }));
    },

    // ---------------- tactics layer ----------------

    /**
     * Tap a player on the field. First tap gives them the ball; each later tap
     * on a different player draws a numbered pass arrow and moves the ball.
     * Tapping the holder again drops the ball.
     */
    tapForBall: (id) => {
      const m = get().match;
      if (!m) return;
      const player = m.roster.find((p) => p.id === id);
      if (!player || !player.onField) return;

      // Only one ball on the board — taking it clears any opponent holder.
      const takeBall = (cur: MatchState) => ({
        ...cur,
        holder: id,
        opponent: { ...cur.opponent, holder: null },
      });

      if (m.holder === null) {
        patch(takeBall, false);
        return;
      }
      if (m.holder === id) {
        patch((cur) => ({ ...cur, holder: null }), false);
        return;
      }
      const from = m.roster.find((p) => p.id === m.holder);
      if (!from) {
        patch(takeBall, false);
        return;
      }
      const arrow: PassArrow = {
        id: makeId('a'),
        n: m.arrows.length + 1,
        from: { x: from.x, y: from.y },
        to: { x: player.x, y: player.y },
      };
      patch(
        (cur) => ({
          ...cur,
          arrows: [...cur.arrows, arrow],
          holder: id,
          opponent: { ...cur.opponent, holder: null },
        }),
        false
      );
    },

    /** Wipe arrows, trails, drawings and possession. Positions are left alone. */
    clearBoard: () => {
      patch(
        (m) => ({
          ...m,
          arrows: [],
          ghosts: [],
          drawings: [],
          shots: [],
          holder: null,
          opponent: { ...m.opponent, holder: null },
        }),
        false
      );
    },

    addDrawing: (points) => {
      const draw: FreeDraw = { id: makeId('d'), points };
      patch((m) => ({ ...m, drawings: [...m.drawings, draw] }), false);
    },

    /** Toggle a shot-on-goal marker at (x, y); a second tap nearby clears it. */
    toggleShot: (x, y) => {
      patch((m) => {
        const near = m.shots.find(
          (s) => (s.x - x) ** 2 + (s.y - y) ** 2 < 60 * 60
        );
        if (near) {
          return { ...m, shots: m.shots.filter((s) => s.id !== near.id) };
        }
        // Line origin: the ball holder if there is one, else out from the goal.
        const holder = m.holder
          ? m.roster.find((p) => p.id === m.holder && p.onField)
          : null;
        // Centre and mid-line differ by surface (soccer 600x840, court 500x940).
        const isHoops = m.sport === 'basketball';
        const cx = isHoops ? 250 : 300;
        const mid = isHoops ? 470 : 400;
        const off = isHoops ? 170 : 150;
        const fromX = holder ? holder.x : cx;
        const fromY = holder ? holder.y : y < mid ? y + off : y - off;
        return {
          ...m,
          shots: [...m.shots, { id: makeId('shot'), x, y, fromX, fromY }],
        };
      }, false);
    },

    addGhost: (label, origin, to, carry, opponent, points) => {
      const ghost: Ghost = {
        id: makeId('g'),
        label,
        origin,
        to,
        points,
        carry,
        opponent,
      };
      patch((m) => ({ ...m, ghosts: [...m.ghosts, ghost] }), false);
    },

    clearGhosts: () => {
      patch((m) => ({ ...m, ghosts: [] }), false);
    },

    // ---------------- opponent shadow team ----------------

    toggleOpponent: () => {
      patch((m) => {
        const on = !m.opponent.on;
        const pos =
          on && (!m.opponent.pos || m.opponent.pos.length !== m.size)
            ? oppPosFor(m, m.opponent.formationIdx)
            : m.opponent.pos;
        return { ...m, opponent: { ...m.opponent, on, pos, holder: null } };
      });
    },

    setOpponentFormation: (idx) => {
      patch((m) => {
        const formationIdx = clamp(idx, 0, Math.max(0, oppCount(m) - 1));
        const next: MatchState = {
          ...m,
          opponent: {
            ...m.opponent,
            formationIdx,
            pos: oppPosFor(m, formationIdx),
            holder: null,
          },
        };
        // Our man defense follows their offense: re-derive and re-home.
        if (ourManDefense(next) && next.opponent.on) {
          next.roster = placeOnSlots(next.roster, slotsOf(next));
        }
        return next;
      });
    },

    /** Toggle which opponent has the ball; taking it clears our player's ball. */
    /**
     * Double-tap an opponent. First tap gives them the ball; a tap on a
     * different opponent draws their numbered pass (orange) and moves the
     * ball; tapping the holder again drops it. Mirrors tapForBall.
     */
    tapOpponentBall: (index) => {
      patch((m) => {
        const cur = m.opponent.holder;
        const pos = m.opponent.pos ?? [];
        if (cur === index) {
          return { ...m, opponent: { ...m.opponent, holder: null } };
        }
        const from = cur != null ? pos[cur] : undefined;
        const to = pos[index];
        const arrow: PassArrow | null =
          from && to
            ? {
                id: makeId('a'),
                n: m.arrows.length + 1,
                from: { x: from.x, y: from.y },
                to: { x: to.x, y: to.y },
                opponent: true,
              }
            : null;
        return {
          ...m,
          arrows: arrow ? [...m.arrows, arrow] : m.arrows,
          // Only one ball on the board — clear ours when an opponent takes it.
          holder: null,
          opponent: { ...m.opponent, holder: index },
        };
      }, false);
    },

    moveOpponent: (index, x, y) => {
      patch((m) => {
        if (!m.opponent.pos) return m;
        const pos = m.opponent.pos.map((p, i) => (i === index ? { x, y } : p));
        return { ...m, opponent: { ...m.opponent, pos } };
      });
    },

    resetOpponent: () => {
      patch((m) => {
        const next: MatchState = {
          ...m,
          opponent: { ...m.opponent, pos: oppPosFor(m, m.opponent.formationIdx) },
        };
        // Reset runs our positions first, then this; with a man defense our
        // spots depend on theirs, so re-form (and re-home) on the reset offense.
        if (ourManDefense(next) && next.opponent.on) {
          next.roster = placeOnSlots(next.roster, slotsOf(next));
        }
        return next;
      });
    },
  };
});

// Flush the current match to disk whenever the app leaves the foreground, so
// the lineup survives being closed even if a per-mutation write was mid-flight.
AppState.addEventListener('change', (state) => {
  if (state !== 'active') void useMatch.getState().save();
});

export const onFieldCount = (m: MatchState) =>
  m.roster.filter((p) => p.onField).length;

/** How many red cards this game — each one drops the effective team size. */
export const redCardCount = (m: MatchState) =>
  m.roster.filter((p) => m.cards[p.id] === 'red').length;

/** How many players have fouled out (basketball fouls or lacrosse penalties). */
export const fouledOutCount = (m: MatchState) =>
  m.roster.filter(
    (p) => (m.fouls[p.id] ?? 0) >= FOUL_OUT || isFouledOutLax(m.penalties[p.id])
  ).length;

/** Effective on-field cap: team size minus anyone sent off or fouled out. */
export const fieldCap = (m: MatchState) =>
  m.size - redCardCount(m) - fouledOutCount(m);
