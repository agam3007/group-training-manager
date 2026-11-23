import { env } from "@/env/env";
import type { WeekPublicationStatus } from "@/shared/types";

const API = `${env.apiUrl}/publications`;

async function send<T>(url: string, method: string, body?: unknown): Promise<T> {
  const res = await fetch(url, {
    method,
    headers: { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`Request failed: ${method} ${url}`);
  return res.json();
}

/** Publishing state of the week (YYYY-MM-DD of its first day) for every group, or one. */
export const getWeekStatuses = (weekStart: string, groupId?: string) =>
  send<WeekPublicationStatus[]>(`${API}/status?weekStart=${weekStart}${groupId ? `&groupId=${encodeURIComponent(groupId)}` : ""}`, "GET");

export const publishWeek = (groupId: string, weekStart: string) => send<WeekPublicationStatus>(`${API}/publish`, "POST", { groupId, weekStart });

export const publishAllReady = (weekStart: string) =>
  send<{ published: WeekPublicationStatus[]; skipped: number }>(`${API}/publish-all`, "POST", { weekStart });
