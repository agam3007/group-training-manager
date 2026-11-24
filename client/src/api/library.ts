import { env } from "@/env/env";
import type { LibraryStat, LibraryUse } from "@/shared/types";

const API = `${env.apiUrl}/library`;

export async function getLibraryStats(): Promise<LibraryStat[]> {
  const res = await fetch(`${API}/stats`);
  if (!res.ok) throw new Error("Failed to load library stats");
  return res.json();
}

export async function getLibraryUses(trainingId: string): Promise<LibraryUse[]> {
  const res = await fetch(`${API}/${encodeURIComponent(trainingId)}/uses`);
  if (!res.ok) throw new Error("Failed to load workout uses");
  return res.json();
}

/** The coach's feedback on the workout of one session. */
export async function saveWorkoutFeedback(sessionId: string, rating: number, tags: string[], note?: string) {
  const res = await fetch(`${env.apiUrl}/sessions/${encodeURIComponent(sessionId)}/feedback`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ rating, tags, note }),
  });
  if (!res.ok) throw new Error("Failed to save feedback");
  return res.json();
}

export async function removeWorkoutFeedback(sessionId: string) {
  const res = await fetch(`${env.apiUrl}/sessions/${encodeURIComponent(sessionId)}/feedback`, { method: "DELETE" });
  if (!res.ok) throw new Error("Failed to remove feedback");
}
