import { env } from "@/env/env";
import type { SessionOccurrence, SessionException, TimeOfDay, SessionAthletePlan, SessionReport, SessionSplit, SplitMove, VariantMode, ExecutionStatus, SessionFeedbackBody, Training } from "@/shared/types";

const API = `${env.apiUrl}/sessions`;

async function send<T>(url: string, method: string, body?: unknown): Promise<T> {
  const res = await fetch(url, {
    method,
    headers: { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`Request failed: ${method} ${url}`);
  return res.json();
}

/** `athleteId`: athlete view = the athlete's groups (by membership on each date) + their personal sessions. */
export async function getSessionsRange(
  start: Date,
  end: Date,
  /** postponed: also the sessions missed in the range and postponed out of it (marked `postponedOut`) */
  opts: { groupId?: string; athleteId?: string; postponed?: boolean } = {}
): Promise<SessionOccurrence[]> {
  const q = new URLSearchParams({ start: start.toISOString(), end: end.toISOString() });
  if (opts.groupId) q.set("groupId", opts.groupId);
  if (opts.athleteId) q.set("athleteId", opts.athleteId);
  if (opts.postponed) q.set("postponed", "1");
  const res = await fetch(`${API}/range?${q}`);
  if (!res.ok) throw new Error("Failed to load sessions");
  return res.json();
}

/** Cancel many occurrences at once (holiday, closed facility, weather). Moved / extra sessions are cancelled too if their id resolves. */
export const bulkCancelSessions = (ids: string[], note?: string) =>
  send<{ cancelled: number; skipped: number }>(`${API}/bulk-cancel`, "POST", { ids, note });

export const cancelSession = (id: string, note?: string) =>
  send<SessionException>(`${API}/${encodeURIComponent(id)}/cancel`, "PUT", { note });

export const moveSession = (id: string, startTime: Date, endTime: Date, note?: string) =>
  send<SessionException>(`${API}/${encodeURIComponent(id)}/move`, "PUT", {
    startTime: startTime.toISOString(),
    endTime: endTime.toISOString(),
    note,
  });

/**
 * Re-time a one-time session. `timeOfDay` (personal sessions): a part of the day; null = an exact hour again.
 * `sports`: the session's sports ([] = not set). Omitted = unchanged.
 */
export const updateExtraSession = (id: string, startTime: Date, endTime: Date, timeOfDay?: TimeOfDay | null, sports?: SessionSport[]) =>
  send<SessionException>(`${API}/extra/${encodeURIComponent(id)}`, "PUT", {
    startTime: startTime.toISOString(),
    endTime: endTime.toISOString(),
    ...(timeOfDay !== undefined ? { timeOfDay } : {}),
    ...(sports ? { sports } : {}),
  });

type SessionSport = "swim" | "run" | "bike" | "gym";

/** One-time session for a group OR (personal session) for one athlete. */
export const createExtraSession = (data: {
  groupId?: string;
  athleteId?: string;
  startTime: Date;
  endTime: Date;
  title?: string;
  note?: string;
  /** personal sessions only: no exact hour */
  timeOfDay?: TimeOfDay;
  /** what the session is, before a workout is written */
  sports?: SessionSport[];
}) =>
  send<SessionException>(`${API}/extra`, "POST", {
    ...data,
    startTime: data.startTime.toISOString(),
    endTime: data.endTime.toISOString(),
  });

/** Copies of one session (workout, levels, lanes, place, sports) as one-time sessions on other dates / times. */
export const duplicateSession = (id: string, targets: { startTime: Date; endTime: Date; timeOfDay?: TimeOfDay }[]) =>
  send<SessionException[]>(`${API}/${encodeURIComponent(id)}/duplicate`, "POST", {
    targets: targets.map((x) => ({ startTime: x.startTime.toISOString(), endTime: x.endTime.toISOString(), timeOfDay: x.timeOfDay })),
  });

/** Write / replace the workout of one session (stored as a copy, independent of the library). */
export const setSessionWorkout = (id: string, training: Training) =>
  send<unknown>(`${API}/${encodeURIComponent(id)}/workout`, "PUT", { training });

export const removeSessionWorkout = (id: string) =>
  send<{ message: string }>(`${API}/${encodeURIComponent(id)}/workout`, "DELETE");

export interface AthletePlanBody {
  mode: "adapted" | "replaced";
  scale?: number;
  note?: string;
  training?: Training;
}

/** An athlete's personal version of one group session. */
export const setAthletePlan = (occId: string, athleteId: string, body: AthletePlanBody) =>
  send<SessionAthletePlan>(`${API}/${encodeURIComponent(occId)}/athletes/${encodeURIComponent(athleteId)}`, "PUT", body);

export const removeAthletePlan = (occId: string, athleteId: string) =>
  send<{ message: string }>(`${API}/${encodeURIComponent(occId)}/athletes/${encodeURIComponent(athleteId)}`, "DELETE");

/** Undo a cancel/move, or delete an extra session. */
export const removeSessionException = (id: string) =>
  send<{ message: string }>(`${API}/${encodeURIComponent(id)}/exception`, "DELETE");

export async function getSessionReport(id: string): Promise<SessionReport | null> {
  const res = await fetch(`${API}/${encodeURIComponent(id)}/report`);
  if (!res.ok) throw new Error("Failed to load report");
  return res.json();
}

export const setSessionReport = (id: string, body: { status: ExecutionStatus }) =>
  send<SessionReport>(`${API}/${encodeURIComponent(id)}/report`, "PUT", body);

export const removeSessionReport = (id: string) => send<{ message: string }>(`${API}/${encodeURIComponent(id)}/report`, "DELETE");

/** Feedback after a session (how much was done, RPE, rating, note): the whole session, or one athlete in it. */
export const saveSessionFeedback = (id: string, body: SessionFeedbackBody) =>
  send<{ message: string }>(`${API}/${encodeURIComponent(id)}/feedback`, "PUT", body);

export const removeSessionFeedback = (id: string, athleteId?: string) =>
  send<{ message: string }>(`${API}/${encodeURIComponent(id)}/feedback${athleteId ? `?athleteId=${encodeURIComponent(athleteId)}` : ""}`, "DELETE");

// ---- levels (sub-groups) and lanes of one group session ----

export const getSessionSplit = (id: string) => send<SessionSplit>(`${API}/${encodeURIComponent(id)}/split`, "GET");

/** Pool, lanes and one-off athlete moves of ONE session. Only the fields you pass change. */
export const saveSessionSplit = (id: string, body: { facilityId?: string | null; place?: string | null; perLane?: string[]; coachId?: string | null; levelCoaches?: Record<string, string>; attend?: Record<string, boolean | null>; lanes?: Record<string, number[]>; moves?: SplitMove[] }) =>
  send<SessionSplit>(`${API}/${encodeURIComponent(id)}/split`, "PUT", body);

export interface VariantBody {
  mode: VariantMode;
  /** a lane of the level (the level is split per lane) */
  lane?: number;
  scale?: number;
  note?: string;
  training?: Training;
}

export const saveLevelVariant = (id: string, divisionId: string, subgroupId: string, body: VariantBody) =>
  send<SessionSplit>(`${API}/${encodeURIComponent(id)}/split/variants/${encodeURIComponent(divisionId)}/${encodeURIComponent(subgroupId)}`, "PUT", body);

export const removeLevelVariant = (id: string, divisionId: string, subgroupId: string, lane?: number) =>
  send<SessionSplit>(`${API}/${encodeURIComponent(id)}/split/variants/${encodeURIComponent(divisionId)}/${encodeURIComponent(subgroupId)}${lane ? `?lane=${lane}` : ""}`, "DELETE");

/** Drop every level / lane override of one session. */
export const resetSessionSplit = (id: string) => send<{ message: string }>(`${API}/${encodeURIComponent(id)}/split`, "DELETE");
