import { env } from "@/env/env";
import type { SessionOccurrence, SessionException, Training } from "@/shared/types";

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

export async function getSessionsRange(start: Date, end: Date, groupId?: string): Promise<SessionOccurrence[]> {
  const q = new URLSearchParams({ start: start.toISOString(), end: end.toISOString() });
  if (groupId) q.set("groupId", groupId);
  const res = await fetch(`${API}/range?${q}`);
  if (!res.ok) throw new Error("Failed to load sessions");
  return res.json();
}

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

export const createExtraSession = (data: { groupId: string; startTime: Date; endTime: Date; title?: string; note?: string }) =>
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

/** Undo a cancel/move, or delete an extra session. */
export const removeSessionException = (id: string) =>
  send<{ message: string }>(`${API}/${encodeURIComponent(id)}/exception`, "DELETE");
