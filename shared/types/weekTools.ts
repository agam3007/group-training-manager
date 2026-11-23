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

export interface CopyResult {
  written: number;
  /** target sessions that already had a workout (not overwritten) */
  skippedExisting: number;
  /** source sessions with no matching target session (different weekdays / fewer slots) */
  unmatched: number;
}
