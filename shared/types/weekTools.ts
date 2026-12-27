import type { TrainingSnapshot } from "./training";

/** A non-training item on the board (biometric test, meeting, ...): has a time, groups / athletes and an optional companion instructor. */
export interface BoardEvent {
  id: string;
  type: string; // free label: "test", "meeting", "camp", "other"...
  title: string;
  startTime: string; // ISO
  endTime: string; // ISO
  groupIds: string[];
  athleteIds: string[];
  instructorId?: string;
  note?: string;
  createdAt: string;
}

/** A week of one group saved to be applied again: the workouts by weekday and order within the day. */
export interface WeekTemplate {
  id: string;
  name: string;
  sport?: string;
  createdAt: string;
  items: { dayOfWeek: number; order: number; training: TrainingSnapshot }[];
}

export interface CopyWeekRequest {
  groupId: string;
  /** YYYY-MM-DD of the source week's first day (Sunday) */
  weekStart: string;
  /** how many weeks after the source week to copy into (0 = none) */
  weeksAhead: number;
  /** other groups to copy this week into (the source week of each) */
  otherGroupIds: string[];
  /** volume factor for other groups, percent (100 = same) */
  scalePercent: number;
  /** replace workouts the target sessions already have */
  overwrite: boolean;
}

/** Copy the week before `weekStart` into it: one group, one athlete's personal sessions, or (neither) every group. */
export interface CopyPreviousRequest {
  groupId?: string;
  athleteId?: string;
  /** YYYY-MM-DD of the TARGET week's first day (Sunday); the source is the week before */
  weekStart: string;
  overwrite: boolean;
  /**
   * "workouts" (default): the sessions with what is written in them. "structure": only which sessions there are, on
   * which day and time, and their sport: the one-time and personal sessions are created empty (regular group sessions
   * already repeat from the group's schedule).
   */
  mode?: "workouts" | "structure";
  /** count only, write nothing (the dialog's preview) */
  dryRun?: boolean;
}

export interface CopyResult {
  written: number;
  /** one-time sessions of the source week created in the target week (copy from last week only) */
  created?: number;
  /** source sessions there was something to copy from (copy from last week only) */
  source?: number;
  /** target sessions that already had a workout (not overwritten) */
  skippedExisting: number;
  /** source sessions with no matching target session (different weekdays / fewer slots) */
  unmatched: number;
  /** structure only: one-time sessions already there this week (an earlier copy) */
  already?: number;
  /** structure only: the group's regular sessions this week, which repeat by themselves */
  regular?: number;
}
