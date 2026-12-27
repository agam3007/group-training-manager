import type { TrainingSnapshot } from "./training";

/** What an athlete sees of one week: only what the coach PUBLISHED (never drafts), plus their own adaptations. */
export interface AthleteWeekSession {
  id: string; // stable occurrence id
  startTime: string;
  endTime: string;
  /** a personal session with no exact hour: a part of the day (start/end are nominal) */
  timeOfDay?: import("./session").TimeOfDay;
  groupId: string;
  groupName: string;
  groupColor?: string;
  cancelled: boolean;
  /** the athlete's own extra session (not part of a group's publication) */
  personal?: boolean;
  title?: string;
  /** the published workout (or, for a "replaced" adaptation, the athlete's own workout) */
  training?: TrainingSnapshot;
  /** the athlete's personal version of this session */
  adaptation?: { mode: "adapted" | "replaced"; scale?: number; note?: string };
  /** the athlete's level (sub-group) in this session and its lanes, when the group is split */
  level?: { name: string; lanes: number[]; note?: string };
  feedback?: AthleteFeedback;
}

export interface AthleteFeedback {
  rpe?: number; // 1-10
  status?: import("./session").ExecutionStatus;
  note?: string;
  /** status "modified": the workout as it was actually done (written by the coach on the board) */
  performed?: import("./training").TrainingSnapshot;
  at: string;
}

export interface AthleteWeek {
  athleteId: string;
  athleteName: string;
  weekStart: string; // YYYY-MM-DD
  groups: { groupId: string; groupName: string; published: boolean; publishedAt?: string }[];
  sessions: AthleteWeekSession[];
}
