// Pre-planned sub rotations (basketball). A plan is a list of lineups:
// lineups[0] is the starting five, each later entry the court after the next
// wave of subs. Storing lineups (not swaps) keeps every page independent —
// changing wave 2 never ripples into wave 3.

import type { RotationPlan } from './types';

export const emptyRotation = (): RotationPlan => ({ lineups: [[]] });

/**
 * Accept whatever shape was saved: the current { lineups }, the first
 * release's { starters, waves } (walked into lineups), or nothing at all.
 */
export function normalizeRotation(raw: unknown): RotationPlan {
  const r = raw as
    | { lineups?: unknown; starters?: unknown; waves?: unknown }
    | null
    | undefined;
  const ids = (v: unknown): string[] =>
    Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && x !== '') : [];
  if (r && Array.isArray(r.lineups)) {
    const lineups = r.lineups.map(ids);
    return { lineups: lineups.length ? lineups : [[]] };
  }
  if (r && Array.isArray(r.starters)) {
    const lineups: string[][] = [ids(r.starters)];
    const waves = Array.isArray(r.waves) ? (r.waves as { out?: unknown; in?: unknown }[]) : [];
    for (const w of waves) {
      const prev = lineups[lineups.length - 1];
      const outs = ids(w?.out);
      const next = prev.filter((id) => !outs.includes(id));
      for (const id of ids(w?.in)) if (!next.includes(id)) next.push(id);
      lineups.push(next);
    }
    return { lineups };
  }
  return emptyRotation();
}

/** How many of the plan's lineups each player is in. */
export function lineupCounts(plan: RotationPlan): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const lineup of plan.lineups) {
    for (const id of lineup) counts[id] = (counts[id] ?? 0) + 1;
  }
  return counts;
}

/** Drop anyone no longer on the roster. */
export function pruneRotation(plan: RotationPlan, ids: Set<string>): RotationPlan {
  return { lineups: plan.lineups.map((l) => l.filter((id) => ids.has(id))) };
}

/** Who comes off and who goes on between lineup k-1 and lineup k. */
export function waveDiff(plan: RotationPlan, k: number): { out: string[]; in: string[] } {
  const before = plan.lineups[k - 1] ?? [];
  const after = plan.lineups[k] ?? [];
  return {
    out: before.filter((id) => !after.includes(id)),
    in: after.filter((id) => !before.includes(id)),
  };
}

/**
 * How many consecutive lineups, ending at lineup k, the player has been on
 * (`on` true) or off (`on` false). 1 means "just this one".
 */
export function streakAt(plan: RotationPlan, k: number, id: string, on: boolean): number {
  let n = 0;
  for (let i = k; i >= 0; i--) {
    const isOn = plan.lineups[i]?.includes(id) ?? false;
    if (isOn !== on) break;
    n++;
  }
  return n;
}

export const rotationIsEmpty = (plan: RotationPlan) =>
  plan.lineups.length <= 1 && (plan.lineups[0]?.length ?? 0) === 0;
