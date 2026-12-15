import type { TrainingSnapshot } from "./training";
import type { AssignmentRole } from "./staff";
import type { SessionSplit, SessionVariant } from "./split";

/**
 * Stable group session occurrence (doc 18). Id = `group-<groupId>-<YYYYMMDD>-<slotIndex>`
 * (same format the dashboard and attendance already use). A moved occurrence keeps its
 * original id, so attendance recorded against it stays attached.
 */
export type OccurrenceStatus = "regular" | "moved" | "cancelled" | "extra";

export interface SessionOccurrence {
  id: string;
  groupId: string;
  groupName: string;
  groupColor?: string;
  sport?: string;
  /** the sports of this session, from its slot in the group schedule (a workout's own sports win when one is written) */
  sports?: ("swim" | "run" | "bike")[];
  startTime: string; // ISO — effective time (after a move)
  endTime: string;
  originalStartTime?: string; // ISO — set when moved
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
  /** what the athletes reported after the session (RPE 1-10 + note), see the athlete week */
  /** the coach's feedback on this session's workout (stars, tags, note) */
  coachFeedback?: { rating: number; tags: string[]; note?: string };
  athleteFeedback?: { athleteId: string; athleteName: string; rpe: number; note?: string }[];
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
  note?: string;
  createdAt: string;
}

/** Manual execution report of one session (doc 18). `source` leaves room for device data later. */
export type ExecutionStatus = "done" | "modified" | "not_done";

export interface SessionReport {
  id: string; // = occurrence id
  status: ExecutionStatus;
  source: "manual" | "device";
  updatedAt: string;
}
