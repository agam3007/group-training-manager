import type { Goal } from "./athlete";

/**
 * One entity for races, tests, camps and goals (doc 18 §6), owned by a group OR an athlete (never both).
 * Priority follows the race hierarchy: A = target race, B = secondary, C = training race.
 */
export type GoalKind = "race" | "test" | "camp" | "goal";
export type GoalPriority = "A" | "B" | "C";
export type GoalSport = "swim" | "bike" | "run" | "triathlon";

export interface GoalEvent {
  id: string;
  kind: GoalKind;
  priority?: GoalPriority;
  title: string;
  date: string; // YYYY-MM-DD
  endDate?: string; // YYYY-MM-DD (camps / multi-day)
  sport?: GoalSport;
  location?: string;
  distance?: string;
  target?: string; // the goal ("sub 1:10", "finish")
  notes?: string;
  ownerType: "group" | "athlete";
  ownerId: string;
  plan?: Goal["plan"];
  review?: Goal["review"];
  done?: boolean;
  /** set when copied from a season plan macro event */
  programId?: string;
  createdAt: string;
}
