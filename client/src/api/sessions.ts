import { env } from "@/env/env";
import type { SessionOccurrence, SessionException, SessionAthletePlan, SessionReport, ExecutionStatus, Training } from "@/shared/types";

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
  opts: { groupId?: string; athleteId?: string } = {}
): Promise<SessionOccurrence[]> {
  const q = new URLSearchParams({ start: start.toISOString(), end: end.toISOString() });
  if (opts.groupId) q.set("groupId", opts.groupId);
  if (opts.athleteId) q.set("athleteId", opts.athleteId);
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

export const updateExtraSession = (id: string, startTime: Date, endTime: Date) =>
  send<SessionException>(`${API}/extra/${encodeURIComponent(id)}`, "PUT", {
    startTime: startTime.toISOString(),
    endTime: endTime.toISOString(),
  });

/** One-time session for a group OR (personal session) for one athlete. */
export const createExtraSession = (data: { groupId?: string; athleteId?: string; startTime: Date; endTime: Date; title?: string; note?: string }) =>
  send<SessionException>(`${API}/extra`, "POST", {
    ...data,
    startTime: data.startTime.toISOString(),
    endTime: data.endTime.toISOString(),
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
