import { env } from "@/env/env";
import type { GoalEvent } from "@/shared/types";

const API = `${env.apiUrl}/goals`;

export type GoalInput = Omit<GoalEvent, "id" | "createdAt" | "programId">;

async function send<T>(url: string, method: string, body?: unknown): Promise<T> {
  const res = await fetch(url, {
    method,
    headers: { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`Request failed: ${method} ${url}`);
  return res.json();
}

/** Goals whose dates overlap [from, to] (YYYY-MM-DD). */
export async function getGoals(from: string, to: string, opts: { ownerType?: string; ownerId?: string } = {}): Promise<GoalEvent[]> {
  const q = new URLSearchParams({ from, to });
  if (opts.ownerType) q.set("ownerType", opts.ownerType);
  if (opts.ownerId) q.set("ownerId", opts.ownerId);
  const res = await fetch(`${API}?${q}`);
  if (!res.ok) throw new Error("Failed to load goals");
  return res.json();
}

export const createGoal = (data: GoalInput) => send<GoalEvent>(API, "POST", data);
export const updateGoal = (id: string, data: GoalInput) => send<GoalEvent>(`${API}/${encodeURIComponent(id)}`, "PUT", data);
export const deleteGoal = (id: string) => send<{ message: string }>(`${API}/${encodeURIComponent(id)}`, "DELETE");
