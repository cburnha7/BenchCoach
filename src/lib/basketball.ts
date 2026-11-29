// Basketball geometry, drawn to true proportions at 10 px/ft.
//
//  - HALF court (470x500): the hoop is on the RIGHT (baseline right, half-court
//    line left). This is where the sets are authored: four spread offensive
//    sets (5 Out, 4 Out 1 In, 3 Out 2 In, Horns) and three defenses (Man,
//    2-3 Zone, 3-2 Zone). Slot order is position order: 1 = PG, 2 = SG, 3 = SF,
//    4 = PF, 5 = C, which the rotation planner's 1–5 map onto.
//  - FULL court (500x940): vertical. We defend the bottom and attack the top.
//    The same sets, derived from the half-court ones: on offense, positions 1
//    and 2 bring the ball up the backcourt and 3–5 are already at their spots
//    at the attacking end; on defense all five sit in the set at our end.
//
// A team is shown as either its offense or its defense (the Off/Def toggle);
// the opponent shadow, when on, takes the opposite role.

import type { Formation, Slot } from './formations';
import type { Side } from './types';

export const COURT_W = 500;
export const COURT_H = 940;
export const HALF_W = 470;
export const HALF_H = 500;

export type CourtMode = 'full' | 'half';

// ------------------------------ half court ----------------------------------

// Half-court geometry the offense sits on (10 px/ft, rim at 412,250):
//   - 3-pt arc radius 237.5 (23.75 ft) around the rim; corner lines at y=35 /
//     y=465, 22 ft from the rim's axis. Perimeter spots stand ~25 ft out, a
//     step beyond the arc, so the shape is clearly "outside".
//   - Paint x 275..465, y 170..330. Elbows at (275,170)/(275,330). Low blocks
//     ~7 ft off the baseline (x≈400), a step outside the lane line.
// Spots (all measured from the rim):
const TOP = { x: 157, y: 250 }; //  top of the key, 25.5 ft
const WING_L = { x: 232, y: 70 }; //  45° wing, 25.5 ft
const WING_R = { x: 232, y: 430 };
const CORNER_L = { x: 440, y: 32 }; //  deep corner, just beyond the corner 3
const CORNER_R = { x: 440, y: 468 };
const SLOT_L = { x: 177, y: 150 }; //  guard "slot", lane line extended, 25.5 ft
const SLOT_R = { x: 177, y: 350 };
const FT_WING_L = { x: 255, y: 55 }; // free-throw-line-extended wing, 25 ft
const FT_WING_R = { x: 255, y: 445 };
const ELBOW_L = { x: 268, y: 165 }; // a step above the elbow
const ELBOW_R = { x: 268, y: 335 };
const BLOCK_L = { x: 400, y: 150 }; // low block, outside the lane
const BLOCK_R = { x: 400, y: 350 };

const HALF_OFFENSE: Record<number, Formation[]> = {
  5: [
    {
      // Everyone on the perimeter: point, two wings, two corners. The lane is
      // empty for drives and cuts.
      name: '5 Out',
      labels: ['PG', 'SG', 'SF', 'PF', 'C'],
      slots: [TOP, WING_L, WING_R, CORNER_L, CORNER_R],
    },
    {
      // Two guards in the slots, two wings at the free-throw line extended,
      // one post on the low block.
      name: '4 Out 1 In',
      labels: ['PG', 'SG', 'SF', 'PF', 'C'],
      slots: [SLOT_L, SLOT_R, FT_WING_L, FT_WING_R, BLOCK_R],
    },
    {
      // Point and two wings outside, two posts on the blocks.
      name: '3 Out 2 In',
      labels: ['PG', 'SG', 'SF', 'PF', 'C'],
      slots: [TOP, WING_L, WING_R, BLOCK_L, BLOCK_R],
    },
    {
      // Point up top, both bigs at the elbows, shooters spotted in the corners.
      name: 'Horns',
      labels: ['PG', 'SG', 'SF', 'PF', 'C'],
      slots: [TOP, CORNER_L, CORNER_R, ELBOW_L, ELBOW_R],
    },
  ],
};

const HALF_DEFENSE: Record<number, Formation[]> = {
  5: [
    {
      name: 'Man',
      labels: ['D', 'D', 'D', 'D', 'D'],
      slots: [
        { x: 200, y: 250 },
        { x: 285, y: 130 },
        { x: 285, y: 370 },
        { x: 370, y: 200 },
        { x: 370, y: 300 },
      ],
    },
    {
      name: '2-3 Zone',
      labels: ['D', 'D', 'D', 'D', 'D'],
      slots: [
        { x: 250, y: 175 },
        { x: 250, y: 325 },
        { x: 395, y: 105 },
        { x: 415, y: 250 },
        { x: 395, y: 395 },
      ],
    },
    {
      name: '3-2 Zone',
      labels: ['D', 'D', 'D', 'D', 'D'],
      slots: [
        { x: 235, y: 250 },
        { x: 285, y: 130 },
        { x: 285, y: 370 },
        { x: 395, y: 190 },
        { x: 395, y: 310 },
      ],
    },
  ],
};

/** Rim centre for the half court (matches the drawn hoop). */
const HALF_RIM = { x: 412, y: 250 };

/** True when a half-court defense set is man-to-man (it mirrors the offense). */
// ------------------------------ full court ----------------------------------

const TOP_RIM: Slot = { x: 250, y: 58 };
const BOTTOM_RIM: Slot = { x: 250, y: 882 };

/** A half-court spot (hoop on the right) moved to the TOP end of the full
 *  court (the end we attack). Depth along the half court's x becomes height;
 *  the half court's y becomes x, keeping the shooter's left on the left. */
const toTopEnd = (s: Slot): Slot => ({ x: s.y, y: 470 - s.x });
/** …and to the BOTTOM end (the end we defend). */
const toBottomEnd = (s: Slot): Slot => ({ x: COURT_W - s.y, y: 470 + s.x });

/** Positions 1 and 2 bringing the ball up our backcourt (we attack the top). */
const BRING_1: Slot = { x: 200, y: 740 };
const BRING_2: Slot = { x: 330, y: 640 };

const derive = (table: Record<number, Formation[]>, map: (s: Slot, i: number) => Slot) =>
  Object.fromEntries(
    Object.entries(table).map(([size, list]) => [
      size,
      list.map((f) => ({ ...f, slots: f.slots.map(map) })),
    ])
  ) as Record<number, Formation[]>;

/** Full-court offense: the half-court sets with 1 and 2 bringing the ball up
 *  and 3–5 already at their spots at the attacking end. */
const FULL_OFFENSE = derive(HALF_OFFENSE, (s, i) =>
  i === 0 ? BRING_1 : i === 1 ? BRING_2 : toTopEnd(s)
);
/** Full-court defense: the half-court sets, set up at our end. */
const FULL_DEFENSE = derive(HALF_DEFENSE, toBottomEnd);

// ------------------------------ man defense ----------------------------------

/** True for the Man entry (same index in half and full court). */
export const bballIsManDefense = (size: number, idx: number): boolean =>
  HALF_DEFENSE[size]?.[idx]?.name === 'Man';

/**
 * Man-to-man defense derived from an offense set: each defender stands a step
 * on the hoop side of the player they're guarding, so Reset matches them up to
 * whatever offense is set. In full court the guarded offense is either ours
 * (we attack the top) or the opponent's (reflected, attacking the bottom), and
 * the defenders of 1 and 2 pick them up in the backcourt.
 */
export function bballManSlots(
  size: number,
  offenseIdx: number,
  mode: CourtMode = 'half',
  offenseIsOpponent = false
): Slot[] {
  let off: Slot[];
  let rim: Slot;
  if (mode === 'half') {
    off = HALF_OFFENSE[size]?.[offenseIdx]?.slots ?? [];
    rim = HALF_RIM;
  } else {
    const ours = FULL_OFFENSE[size]?.[offenseIdx]?.slots ?? [];
    off = offenseIsOpponent ? ours.map((s) => ({ x: s.x, y: COURT_H - s.y })) : ours;
    rim = offenseIsOpponent ? BOTTOM_RIM : TOP_RIM;
  }
  const SHIFT = 46; // ~4.5 ft toward the rim, onto the hoop side of the man
  return off.map((s) => {
    const dx = rim.x - s.x;
    const dy = rim.y - s.y;
    const d = Math.hypot(dx, dy) || 1;
    const step = Math.min(SHIFT, d * 0.5); // don't overshoot a man near the rim
    return { x: s.x + (dx / d) * step, y: s.y + (dy / d) * step };
  });
}

// ------------------------------ accessors -----------------------------------

const ourList = (size: number, mode: CourtMode, side: Side): Formation[] => {
  const table =
    mode === 'full'
      ? side === 'offense'
        ? FULL_OFFENSE
        : FULL_DEFENSE
      : side === 'offense'
        ? HALF_OFFENSE
        : HALF_DEFENSE;
  return table[size] ?? [];
};

export const bballOurList = ourList;

export const bballOurSlots = (size: number, mode: CourtMode, side: Side, idx: number): Slot[] =>
  ourList(size, mode, side)[idx]?.slots ?? [];

export const bballOurLabels = (size: number, mode: CourtMode, side: Side, idx: number): string[] =>
  ourList(size, mode, side)[idx]?.labels ?? [];

/** The opponent takes the OPPOSITE role. In half court that's the other side's
 *  shape (same half); in full court it's the other side's shape reflected to the
 *  far end, so the defense sits back at its own basket rather than on top of us. */
const oppTable = (size: number, mode: CourtMode, side: Side): Formation[] => {
  const wantOffense = side === 'defense'; // opponent is offense when we defend
  const table =
    mode === 'full'
      ? wantOffense
        ? FULL_OFFENSE
        : FULL_DEFENSE
      : wantOffense
        ? HALF_OFFENSE
        : HALF_DEFENSE;
  return table[size] ?? [];
};

export function bballOppList(size: number, mode: CourtMode, side: Side): Formation[] {
  return oppTable(size, mode, side);
}

export function bballOppSlots(size: number, mode: CourtMode, side: Side, idx: number): Slot[] {
  const f = oppTable(size, mode, side)[idx];
  if (!f) return [];
  // Full court: reflect across the centre line so they defend/attack the far
  // hoop. Half court: both teams share the one half, so no reflection.
  return mode === 'full' ? f.slots.map((s) => ({ x: s.x, y: COURT_H - s.y })) : f.slots;
}

export const bballOppLabels = (size: number, mode: CourtMode, side: Side, idx: number): string[] =>
  bballOppList(size, mode, side)[idx]?.labels ?? [];

/** The tappable rim(s) for shot markers. */
export function bballHoops(mode: CourtMode): Slot[] {
  if (mode === 'half') return [{ x: 412, y: 250 }];
  return [
    { x: 250, y: 58 },
    { x: 250, y: 882 },
  ];
}

export const bballDims = (mode: CourtMode) =>
  mode === 'half' ? { w: HALF_W, h: HALF_H } : { w: COURT_W, h: COURT_H };
