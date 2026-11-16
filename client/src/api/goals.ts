import { env } from "@/env/env";
import type { GoalAlert, GoalAlertSettings, GoalAthletePlan, GoalEvent, GoalParticipant } from "@/shared/types";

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

/** The athletes a goal applies to, with their individual plan / review. */
export async function getGoalAthletes(goalId: string): Promise<GoalParticipant[]> {
  const res = await fetch(`${API}/${encodeURIComponent(goalId)}/athletes`);
  if (!res.ok) throw new Error("Failed to load goal athletes");
  return res.json();
}

/** Save one athlete's race plan and/or review (never shared between athletes). */
export const saveGoalAthletePlan = (
  goalId: string,
  athleteId: string,
  body: { plan?: Record<string, string>; review?: Record<string, string> }
) => send<GoalAthletePlan>(`${API}/${encodeURIComponent(goalId)}/athletes/${encodeURIComponent(athleteId)}`, "PUT", body);

/** Upcoming target races (A) with how many athletes still have no plan. */
export async function getGoalAlerts(): Promise<GoalAlert[]> {
  const res = await fetch(`${API}/alerts`);
  if (!res.ok) throw new Error("Failed to load goal alerts");
  return res.json();
}

export async function getGoalAlertSettings(): Promise<GoalAlertSettings> {
  const res = await fetch(`${API}/alert-settings`);
  if (!res.ok) throw new Error("Failed to load alert settings");
  return res.json();
}

export const saveGoalAlertSettings = (settings: GoalAlertSettings) => send<GoalAlertSettings>(`${API}/alert-settings`, "PUT", settings);
