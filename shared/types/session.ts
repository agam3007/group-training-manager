import type { TrainingSnapshot } from "./training";
import type { AssignmentRole } from "./staff";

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
  startTime: string; // ISO — effective time (after a move)
  endTime: string;
  originalStartTime?: string; // ISO — set when moved
  status: OccurrenceStatus;
  title?: string;
  coach?: string;
  /** staff assigned to this session (group assignment covering its date and slot) */
  staff?: { id: string; name: string; role: AssignmentRole }[];
  plannedTraining?: TrainingSnapshot;
  done?: boolean; // attendance recorded
  exceptionId?: string;
  note?: string;
}

/** One-time deviation from a group's recurring schedule. kind=extra is a new one-off session. */
export interface SessionException {
  id: string; // = occurrence id for cancel/move; "extra-<uuid>" for extra
  kind: "cancel" | "move" | "extra";
  groupId: string;
  originalStartTime?: string;
  startTime?: string; // move / extra
  endTime?: string;
  title?: string; // extra
  note?: string;
  createdAt: string;
}
