// Pre-planned sub rotations (basketball). A plan is the starting lineup plus
// successive "waves" of swaps; within a wave, out[i] comes off for in[i]. An
// empty string on either side of a pair is a slot the coach hasn't filled yet.

import type { RotationPlan } from './types';

export const emptyRotation = (): RotationPlan => ({ starters: [], waves: [] });

/**
 * The planned lineup at every step: [0] is the starters, [k] the court after
 * wave k-1. Always waves.length + 1 entries. Tolerant of edits upstream: an
 * "out" who isn't on the court is a no-op, as is an "in" who already is.
 */
export function lineupsOf(plan: RotationPlan): string[][] {
  const lineups: string[][] = [plan.starters.filter(Boolean)];
  for (const w of plan.waves) {
    const prev = lineups[lineups.length - 1];
    const next = prev.filter((id) => !w.out.includes(id));
    for (const id of w.in) if (id && !next.includes(id)) next.push(id);
    lineups.push(next);
  }
  return lineups;
}

/** How many of the plan's lineups each player is in. */
export function lineupCounts(plan: RotationPlan): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const lineup of lineupsOf(plan)) {
    for (const id of lineup) counts[id] = (counts[id] ?? 0) + 1;
  }
  return counts;
}

/**
 * Drop anyone no longer on the roster. A wave's pair goes as a whole when
 * either side is gone, so out[i] and in[i] stay aligned. Unfilled slots ('')
 * are kept.
 */
export function pruneRotation(plan: RotationPlan, ids: Set<string>): RotationPlan {
  const ok = (id: string | undefined) => id === '' || (!!id && ids.has(id));
  const starters = plan.starters.filter((id) => id && ids.has(id));
  const waves = plan.waves.map((w) => {
    const keep = w.out.map((o, i) => ok(o) && ok(w.in[i] ?? ''));
    return {
      out: w.out.filter((_, i) => keep[i]),
      in: w.in.filter((_, i) => keep[i]),
    };
  });
  return { starters, waves };
}

export const rotationIsEmpty = (plan: RotationPlan) =>
  plan.starters.length === 0 && plan.waves.length === 0;
