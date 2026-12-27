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
