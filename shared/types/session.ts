import type { TrainingSnapshot, TrainingType } from "./training";
import type { AssignmentRole } from "./staff";
import type { SessionSplit, SessionVariant } from "./split";

/**
 * Stable group session occurrence (doc 18). Id = `group-<groupId>-<YYYYMMDD>-<slotIndex>`
 * (same format the dashboard and attendance already use). A moved occurrence keeps its
 * original id, so attendance recorded against it stays attached.
 */
export type OccurrenceStatus = "regular" | "moved" | "cancelled" | "extra";

/**
 * A personal session with no exact hour: "day" = some time during the day, or a part of the day. Its start/end then
 * hold a nominal time (day 00:00, morning 07:00, noon 12:00, evening 18:00) + its length, for sorting and load only.
 * Personal sessions only; a group session always has an hour.
 */
export type TimeOfDay = "day" | "morning" | "noon" | "evening";
export const TIME_OF_DAY: TimeOfDay[] = ["day", "morning", "noon", "evening"];

export interface SessionOccurrence {
  id: string;
  groupId: string;
  groupName: string;
  groupColor?: string;
  sport?: string;
  /** the sports of this session, from its slot in the group schedule or set on a one-time session (a workout's own sports win when one is written) */
  sports?: TrainingType[];
  startTime: string; // ISO — effective time (after a move)
  endTime: string;
  /** a personal session with no exact hour (start/end are nominal then) */
  timeOfDay?: TimeOfDay;
  originalStartTime?: string; // ISO — set when moved
  /** ISO: the time this session was planned for when it was moved only after that time had passed (missed, then postponed) */
  postponedFrom?: string;
  /** listed only for its old time (getOccurrences' includePostponed): it was postponed to a date outside the range asked for */
  postponedOut?: boolean;
  status: OccurrenceStatus;
  title?: string;
  coach?: string;
  /** personal session of one athlete (not a group session): groupId is "" */
  personal?: boolean;
  athleteId?: string;
  athleteName?: string;
  /** personal adaptations of athletes inside this group session */
  adaptations?: SessionAthleteAdaptation[];
  /** the filtered athlete's own adaptation of this group session (athlete view only) */
  myPlan?: SessionAthletePlan;
  /** what differs per level / lane in this session (see split.ts) */
  split?: SessionSplit;
  /** the filtered athlete's level variant of this session (athlete view only; a personal plan wins over it) */
  myVariant?: SessionVariant & { subgroupName?: string; lanes?: number[] };
  /** staff assigned to this session (group assignment covering its date and slot) */
  staff?: { id: string; name: string; role: AssignmentRole; /** for this session only (SessionSplit.coachId) */ substitute?: boolean; /** the coach the substitute stands in for */ replaces?: string }[];
  plannedTraining?: TrainingSnapshot;
  done?: boolean; // attendance recorded
  exceptionId?: string;
  note?: string;
  /** manual execution report (done / modified / not done) */
  report?: SessionReport;
  /** the coach's feedback on this session's workout (stars, tags, note) */
  coachFeedback?: { rating: number; tags: string[]; note?: string };
  /** per athlete, after the session: how much was done, RPE 1-10, note (from the athlete week, or written by the coach on the board) */
  athleteFeedback?: { athleteId: string; athleteName: string; status?: ExecutionStatus; rpe?: number; note?: string; performed?: TrainingSnapshot; /** what the athlete's watch recorded for this session */ device?: import("./watch").DeviceActivity }[];
  /** athlete view: this session is on the athlete's watch (sent at) */
  watch?: { sentAt: string };
  /** the session's workout is a test (and the athlete's result, in the athlete's view) */
  test?: import("./testProtocol").SessionTest;
  /** "assignment": a personal workout from the old calendar (training_assignments) — shown read-only in the athlete view */
  source?: "assignment";
}

/**
 * An athlete's personal version of one group session:
 *  - adapted: does the group workout at `scale` % (+ note)
 *  - replaced: does their own workout (`training`) in the same slot
 */
export interface SessionAthletePlan {
  id: string; // `${occurrenceId}__${athleteId}`
  occurrenceId: string;
  athleteId: string;
  mode: "adapted" | "replaced";
  scale?: number; // percent, adapted only
  note?: string;
  training?: TrainingSnapshot; // replaced only
  createdAt: string;
}

export interface SessionAthleteAdaptation {
  athleteId: string;
  athleteName: string;
  mode: "adapted" | "replaced";
  scale?: number;
  note?: string;
  trainingTitle?: string;
}

/** One-time deviation from a group's recurring schedule. kind=extra is a new one-off session. */
export interface SessionException {
  id: string; // = occurrence id for cancel/move; "extra-<uuid>" for extra
  kind: "cancel" | "move" | "extra";
  groupId?: string; // group session ...
  athleteId?: string; // ... or (kind=extra only) a personal session of one athlete
  originalStartTime?: string;
  startTime?: string; // move / extra
  endTime?: string;
  title?: string; // extra
  /** personal extra only: no exact hour, see TimeOfDay */
  timeOfDay?: TimeOfDay;
  /** extra: the sports of this session, set before any workout is written (a workout's own sports win) */
  sports?: TrainingType[];
  note?: string;
  /** move / extra: ISO start of the time the session was missed at, when it was moved only after that time (see postponedAfterMove) */
  postponedFrom?: string;
  createdAt: string;
}

/** How much of a session was carried out: all of it, part of it, something else instead, or nothing. */
export type ExecutionStatus = "done" | "partial" | "modified" | "not_done";

/** Manual report on one whole session (doc 18). `source` leaves room for device data later. */
export interface SessionReport {
  id: string; // = occurrence id
  status?: ExecutionStatus;
  /** the coach's estimate of how hard it was for the group (1-10); the athletes' own RPE is kept apart (athleteFeedback) */
  rpe?: number;
  note?: string;
  /** status "modified": the workout as it was actually done, next to the planned one */
  performed?: TrainingSnapshot;
  source: "manual" | "device";
  updatedAt: string;
}

/**
 * The feedback form of the board, saved in one go. About the whole session, or about one athlete in it (`athleteId`;
 * a personal session is always about its athlete). Saving replaces the previous feedback.
 */
export interface SessionFeedbackBody {
  athleteId?: string;
  status?: ExecutionStatus;
  rpe?: number; // 1-10
  /** how the workout itself worked, 1-5; whole session or personal session only */
  rating?: number;
  tags?: string[];
  note?: string;
  /** status "modified" only: the workout as it was actually done (written in the editor from the planned one) */
  performed?: TrainingSnapshot;
}
