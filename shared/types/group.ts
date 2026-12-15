import type { Goal } from "./athlete";
import type { Note } from "./note";
import type { Division } from "./split";
import type { TrainingType } from "./training";

export interface TrainingTime {
  day: number;
  start: {
    hour: number;
    min: number;
  };
  end: {
    hour: number;
    min: number;
  };
  /** what this session is: several sports = a combined session (e.g. bike + run). Empty = not set */
  sports?: TrainingType[];
}

export interface Group {
  id: string;

  name: string;

  coach: string;

  /** the staff member behind `coach` (chosen from the staff list); `coach` keeps their name for the screens that show text */
  coachId?: string;
  /** set by the server: the coach is no longer active in the staff list (or was deleted) */
  coachInactive?: boolean;

  description?: string;

  level: string;

  sport: string;

  goals?: Goal[];

  maxAthletes?: number;

  color?: string;

  notes?: Note[];

  schedule: TrainingTime[];

  /** branch the group belongs to (org settings > branches) */
  branchId?: string;

  /** splits of the group into levels (per sport); see split.ts */
  divisions?: Division[];

  /**
   * athleteId → the weekdays (0 = Sunday) the athlete trains with the group, for those who do not come to every session
   * (e.g. once a week). Missing or empty = every session. A session can change it once (SessionSplit.attend).
   */
  attendDays?: Record<string, number[]>;

  /** the pool the group usually trains in (a Facility id) */
  facilityId?: string;
}
