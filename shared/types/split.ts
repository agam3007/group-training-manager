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
}

/** inherit = same as the base workout; scaled = base at `scale` %; replaced = own workout */
export type VariantMode = "inherit" | "scaled" | "replaced";

export interface SessionVariant {
  divisionId: string;
  subgroupId: string;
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
