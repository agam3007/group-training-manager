import { env } from "@/env/env";
import type { AthleteFeedback, AthleteWeek } from "@/shared/types";

const API = `${env.apiUrl}/athlete-portal`;

/** The athlete's week as published by the coach (YYYY-MM-DD of the week's first day). */
export async function getAthleteWeek(athleteId: string, weekStart: string): Promise<AthleteWeek> {
  const res = await fetch(`${API}/${encodeURIComponent(athleteId)}/week?weekStart=${weekStart}`);
  if (!res.ok) throw new Error("Failed to load the athlete week");
  return res.json();
}

export async function saveFeedback(athleteId: string, sessionId: string, rpe: number, note?: string): Promise<AthleteFeedback> {
  const res = await fetch(`${API}/${encodeURIComponent(athleteId)}/sessions/${encodeURIComponent(sessionId)}/feedback`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ rpe, note }),
  });
  if (!res.ok) throw new Error("Failed to save feedback");
  return res.json();
}
