import type { Division, SessionSplit, Subgroup } from "@/shared/types";

/** Same rules as the server (services/splitService.ts): a one-off move wins over the standing assignment. */
export function subgroupOf(division: Division, split: SessionSplit | null | undefined, athleteId: string): Subgroup | null {
  const move = split?.moves?.find((m) => m.athleteId === athleteId && m.divisionId === division.id);
  const id = move ? move.subgroupId : division.assignments?.[athleteId];
  return (id && division.subgroups.find((s) => s.id === id)) || null;
}

export const lanesOf = (sub: Subgroup, split: SessionSplit | null | undefined): number[] => split?.lanes?.[sub.id] ?? sub.lanes ?? [];

/** "1-2, 4" from [1,2,4] */
export function laneLabel(lanes: number[]): string {
  const sorted = [...new Set(lanes)].sort((a, b) => a - b);
  const parts: string[] = [];
  for (let i = 0; i < sorted.length; ) {
    let j = i;
    while (j + 1 < sorted.length && sorted[j + 1] === sorted[j] + 1) j++;
    parts.push(j > i ? `${sorted[i]}-${sorted[j]}` : String(sorted[i]));
    i = j + 1;
  }
  return parts.join(", ");
}

export const SUBGROUP_COLORS = ["#2563EB", "#16A34A", "#F59E0B", "#DC2626", "#7C3AED", "#0891B2"];

/** the divisions that apply to a session: the workout's sports (own + every multi-sport step), else the slot's sports, else all */
export function divisionsFor(
  divisions: Division[] | undefined,
  training?: { type?: string; steps?: { sport?: string }[] } | null,
  slotSports?: string[]
): Division[] {
  const all = divisions ?? [];
  const sports = new Set<string>();
  if (training?.type) sports.add(training.type);
  for (const s of training?.steps ?? []) if (s.sport) sports.add(s.sport);
  // no workout written yet: the sport(s) of the schedule slot decide
  if (!sports.size) for (const s of slotSports ?? []) sports.add(s);
  return sports.size ? all.filter((d) => d.sports.some((x) => sports.has(x))) : all;
}
