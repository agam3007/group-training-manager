/**
 * Goal events as the `goals` of athletes and groups (doc 18 §6).
 * The embedded `goals` arrays are retired: reads attach the goals of the entity (legacy fields kept for
 * the existing screens); writes go through /goals.
 */
import { listDocs, deleteDoc } from "../db";
import type { GoalEvent } from "@shared/types";

function legacyShape(g: GoalEvent) {
  return {
    ...g,
    // legacy Goal fields
    type: g.kind === "race" ? "race" : "general",
    raceName: g.kind === "race" || g.kind === "test" ? g.distance : undefined,
  };
}

/** Deleting an athlete / group removes their goals too. */
export async function deleteGoalsOf(ownerId: string): Promise<void> {
  const all = (await listDocs("goal_events")) as GoalEvent[];
  for (const g of all) if (g.ownerId === ownerId) await deleteDoc("goal_events", g.id);
}

export async function attachGoals<T extends { id: string }>(docs: T[], ownerType: "group" | "athlete"): Promise<(T & { goals: unknown[] })[]> {
  const all = ((await listDocs("goal_events")) as GoalEvent[]).filter((g) => g.ownerType === ownerType);
  const byOwner = new Map<string, GoalEvent[]>();
  for (const g of all) byOwner.set(g.ownerId, [...(byOwner.get(g.ownerId) ?? []), g]);
  return docs.map((d) => ({
    ...d,
    goals: (byOwner.get(d.id) ?? []).sort((a, b) => a.date.localeCompare(b.date)).map(legacyShape),
  }));
}
