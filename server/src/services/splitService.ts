/**
 * Levels (sub-groups) and lanes of a group session (see shared/types/split.ts).
 * Pure helpers + the read/write of the per-occurrence split document (table `session_splits`, id = occurrence id).
 */
import { getDoc, upsertDoc, deleteDoc } from "../db";
import type { Division, SessionSplit, SessionVariant, Subgroup } from "@shared/types";

export const emptySplit = (id: string): SessionSplit => ({ id, variants: [], moves: [], updatedAt: new Date().toISOString() });

/** the sports a workout touches (its own type + the sport of every multi-sport step) */
export function sportsOf(training: any): Set<string> {
  const out = new Set<string>();
  if (!training) return out;
  if (training.type) out.add(training.type);
  for (const s of training.steps ?? []) if (s?.sport) out.add(s.sport);
  return out;
}

/** divisions that apply to a workout; without a workout every division applies (the coach is still planning) */
export function divisionsFor(group: any, training: any, slotSports?: string[]): Division[] {
  const divisions: Division[] = Array.isArray(group?.divisions) ? group.divisions : [];
  // the written workout decides; before it exists, the sport(s) of the schedule slot
  const sports = sportsOf(training);
  if (!sports.size) for (const s of slotSports ?? []) sports.add(s);
  if (!sports.size) return divisions;
  return divisions.filter((d) => d.sports.some((s) => sports.has(s)));
}

/** the sub-group an athlete is in for ONE occurrence: a one-off move wins over the standing assignment */
export function subgroupOf(division: Division, split: SessionSplit | null | undefined, athleteId: string): Subgroup | null {
  const move = split?.moves.find((m) => m.athleteId === athleteId && m.divisionId === division.id);
  const id = move ? move.subgroupId : division.assignments?.[athleteId];
  return (id && division.subgroups.find((s) => s.id === id)) || null;
}

export function lanesOf(sub: Subgroup, split: SessionSplit | null | undefined): number[] {
  return split?.lanes?.[sub.id] ?? sub.lanes ?? [];
}

/** what an athlete does in this session because of their level (null = the base workout, nothing special) */
export function variantFor(group: any, split: SessionSplit | null | undefined, training: any, athleteId: string, slotSports?: string[]) {
  for (const division of divisionsFor(group, training, slotSports)) {
    const sub = subgroupOf(division, split, athleteId);
    if (!sub) continue;
    // a lane's own workout is not the level's (athletes are in levels, not lanes)
    const variant = split?.variants.find((v) => v.divisionId === division.id && v.subgroupId === sub.id && !v.lane);
    return { division, subgroup: sub, variant: variant && variant.mode !== "inherit" ? variant : undefined, lanes: lanesOf(sub, split) };
  }
  return null;
}

/**
 * The athlete is expected at this session. Some athletes come only on some weekdays (`group.attendDays`); a session can
 * change it once (`split.attend`). A one-off extra session belongs to no weekday: everyone, unless changed for it.
 * Same rule as the client's `comesTo` (components/groups/AttendDays/attendDays.ts).
 */
export function attends(group: any, split: SessionSplit | null | undefined, athleteId: string, occurrenceId: string): boolean {
  const once = split?.attend?.[athleteId];
  if (once !== undefined) return once;
  const days: number[] | undefined = group?.attendDays?.[athleteId];
  if (!days?.length) return true;
  const m = /^group-.+-(\d{4})(\d{2})(\d{2})-\d+$/.exec(occurrenceId);
  if (!m) return true;
  return days.includes(new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])).getDay());
}

export const getSplit = async (occurrenceId: string): Promise<SessionSplit | null> => (await getDoc("session_splits", occurrenceId)) ?? null;

export async function saveSplit(split: SessionSplit) {
  const clean: SessionSplit = { ...split, updatedAt: new Date().toISOString() };
  const isEmpty = !clean.facilityId && !clean.place && !clean.coachId && !Object.keys(clean.levelCoaches ?? {}).length && !Object.keys(clean.attend ?? {}).length && !clean.perLane?.length && !Object.keys(clean.lanes ?? {}).length && !clean.variants.length && !clean.moves.length;
  if (isEmpty) await deleteDoc("session_splits", clean.id);
  else await upsertDoc("session_splits", clean.id, clean);
  return clean;
}

export const snapshotOf = (t: any) => ({
  id: t.id,
  title: t.title ?? "",
  description: t.description ?? "",
  type: t.type,
  steps: t.steps ?? [],
  equipment: t.equipment ?? [],
  notes: t.notes ?? "",
  goal: t.goal ?? "",
  skills: t.skills ?? "",
  emphasis: t.emphasis ?? "",
  successCriteria: t.successCriteria ?? "",
  levels: t.levels ?? [],
  audience: t.audience ?? "",
  ownPlan: t.ownPlan,
  ...(t.test?.protocolId ? { test: { protocolId: String(t.test.protocolId), name: String(t.test.name ?? "") } } : {}),
  duration: t.duration,
  creationDate: t.creationDate ?? new Date().toISOString(),
});

export type { SessionVariant };
