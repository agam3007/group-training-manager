import { env } from "@/env/env";
import type { BoardEvent, CopyPreviousRequest, CopyResult, CopyWeekRequest, WeekTemplate } from "@/shared/types";

const API = `${env.apiUrl}/week-tools`;

async function send<T>(url: string, method: string, body?: unknown): Promise<T> {
  const res = await fetch(url, {
    method,
    headers: { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`Request failed: ${method} ${url}`);
  return res.json();
}

// week note
export const getWeekNote = (groupId: string, weekStart: string) =>
  send<{ text: string }>(`${API}/note?groupId=${encodeURIComponent(groupId)}&weekStart=${weekStart}`, "GET");
export const setWeekNote = (groupId: string, weekStart: string, text: string) => send<{ text: string }>(`${API}/note`, "PUT", { groupId, weekStart, text });

// copy / templates
export const copyWeek = (req: CopyWeekRequest) => send<CopyResult>(`${API}/copy`, "POST", req);
export const copyPreviousWeek = (req: CopyPreviousRequest) => send<CopyResult>(`${API}/copy-previous`, "POST", req);
export const getTemplates = () => send<WeekTemplate[]>(`${API}/templates`, "GET");
export const saveTemplate = (name: string, groupId: string, weekStart: string) => send<WeekTemplate>(`${API}/templates`, "POST", { name, groupId, weekStart });
export const applyTemplate = (id: string, groupId: string, weekStart: string, overwrite: boolean) =>
  send<CopyResult>(`${API}/templates/${encodeURIComponent(id)}/apply`, "POST", { groupId, weekStart, overwrite });
export const deleteTemplate = (id: string) => send<{ message: string }>(`${API}/templates/${encodeURIComponent(id)}`, "DELETE");

// events
export const getEvents = (from: Date, to: Date) => send<BoardEvent[]>(`${API}/events?from=${from.toISOString()}&to=${to.toISOString()}`, "GET");
export type EventInput = Omit<BoardEvent, "id" | "createdAt">;
export const createEvent = (data: EventInput) => send<BoardEvent>(`${API}/events`, "POST", data);
export const updateEvent = (id: string, data: EventInput) => send<BoardEvent>(`${API}/events/${encodeURIComponent(id)}`, "PUT", data);
export const deleteEvent = (id: string) => send<{ message: string }>(`${API}/events/${encodeURIComponent(id)}`, "DELETE");
