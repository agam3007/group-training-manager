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

/**
 * Race / goal planning is INDIVIDUAL (decided 2026-11-16): one plan + review per goal and athlete,
 * even for a group race. id = `<goalId>__<athleteId>`.
 */
export interface GoalAthletePlan {
  id: string;
  goalId: string;
  athleteId: string;
  plan?: Goal["plan"];
  review?: Goal["review"];
  updatedAt: string;
}

export interface GoalParticipant {
  athleteId: string;
  athleteName: string;
  plan?: Goal["plan"];
  review?: Goal["review"];
}

/**
 * Dashboard alert rules per race priority (org setting). A race alerts from `windowDays` before the date;
 * the level turns warning at `warningDays` and danger at `dangerDays`.
 */
export interface GoalAlertRule {
  enabled: boolean;
  windowDays: number;
  warningDays: number;
  dangerDays: number;
}
export type GoalAlertSettings = Record<GoalPriority, GoalAlertRule>;

/** An upcoming race for the dashboard alert (priorities per the alert settings). */
export interface GoalAlert {
  goal: GoalEvent;
  priority: GoalPriority;
  ownerName: string;
  daysLeft: number;
  level: "info" | "warning" | "danger";
  participants: number;
  withoutPlan: number;
}
