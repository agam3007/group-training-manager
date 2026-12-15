import type { TrainingSnapshot, TrainingType } from "./training";

/**
 * Splitting one group session into levels (sub-groups) and pool lanes.
 *
 *  - A Division is a named split of the group (e.g. "Swim levels") that applies to some sports. A group may have
 *    several divisions (run + bike share one split, swim has another). Each athlete sits in at most one sub-group
 *    per division; an athlete without one does the base workout.
 *  - A SessionSplit holds what differs for ONE occurrence: a variant of the workout per sub-group, lane overrides,
 *    and one-off moves of athletes between sub-groups. Its id is the occurrence id.
 */
export interface Subgroup {
  id: string;
  name: string;
  color?: string;
  /** the instructor of this level (chosen from the staff list); the name is kept for display */
  coachId?: string;
  coachName?: string;
  /** set by the server: the instructor is no longer active in the staff list (or was deleted) */
  coachInactive?: boolean;
  /** default pool lanes of this sub-group (1-based), unless the occurrence overrides them */
  lanes?: number[];
}

export interface Division {
  id: string;
  name: string;
  /** the sports this split applies to */
  sports: TrainingType[];
  subgroups: Subgroup[];
  /** athleteId → subgroupId. Missing = base workout */
  assignments: Record<string, string>;
  /**
   * Athletes moved to their level on trial: the move is already in `assignments`; this keeps until when (ISO date) and
   * the level they came from (""= none), so the coach can keep the move or send them back when it ends.
   */
  trials?: Record<string, LevelTrial>;
}

export interface LevelTrial {
  until: string;
  prev: string;
}

/** inherit = same as the base workout; scaled = base at `scale` %; replaced = own workout */
export type VariantMode = "inherit" | "scaled" | "replaced";

export interface SessionVariant {
  divisionId: string;
  subgroupId: string;
  /** set: what ONE lane of the level does (the level is split per lane, see SessionSplit.perLane); its other lanes do the level's workout */
  lane?: number;
  mode: VariantMode;
  scale?: number;
  note?: string;
  training?: TrainingSnapshot;
}

/** A one-off move of an athlete to another sub-group (or back to the base) for this occurrence only. */
export interface SplitMove {
  athleteId: string;
  divisionId: string;
  /** null = the base workout */
  subgroupId: string | null;
}

export interface SessionSplit {
  id: string; // = occurrence id
  /** overrides the group's pool for this occurrence */
  facilityId?: string;
  /** where this occurrence takes place when it is not one of the facilities (free text, wins over the pool) */
  place?: string;
  /** a substitute coach for this occurrence only (a staff id): replaces the session's main coach */
  coachId?: string;
  /** subgroupId → staff id: a level's substitute instructor for this occurrence only */
  levelCoaches?: Record<string, string>;
  /**
   * athleteId → a one-time change of who comes: true = comes to this occurrence although it is not one of their days,
   * false = does not come although it is (see Group.attendDays)
   */
  attend?: Record<string, boolean>;
  /** levels (subgroup ids) that get a workout per lane in this occurrence; the first lane does the level's own workout */
  perLane?: string[];
  /** subgroupId → lanes, overriding the sub-group's default lanes for this occurrence */
  lanes?: Record<string, number[]>;
  variants: SessionVariant[];
  moves: SplitMove[];
  updatedAt: string;
}

/** Pool (or other place) a group trains in. Lanes are numbered 1..laneCount. */
export interface Facility {
  id: string;
  name: string;
  kind: "pool" | "other";
  /** pool length in metres (25 / 50) */
  length?: number;
  laneCount?: number;
  createdAt: string;
}
