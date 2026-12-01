import { env } from "@/env/env";
import type { WorkoutBlock } from "@/shared/types";

const API = `${env.apiUrl}/workout-blocks`;
const json = { "Content-Type": "application/json" };

export async function getWorkoutBlocks(): Promise<WorkoutBlock[]> {
  const res = await fetch(API);
  if (!res.ok) throw new Error("Failed to fetch blocks");
  return res.json();
}

export async function createWorkoutBlock(block: Partial<WorkoutBlock>): Promise<WorkoutBlock> {
  const res = await fetch(API, { method: "POST", headers: json, body: JSON.stringify(block) });
  if (!res.ok) throw new Error("Failed to create block");
  return res.json();
}

export async function updateWorkoutBlock(id: string, block: Partial<WorkoutBlock>): Promise<WorkoutBlock> {
  const res = await fetch(`${API}/${id}`, { method: "PUT", headers: json, body: JSON.stringify(block) });
  if (!res.ok) throw new Error("Failed to update block");
  return res.json();
}

export async function deleteWorkoutBlock(id: string): Promise<void> {
  const res = await fetch(`${API}/${id}`, { method: "DELETE" });
  if (!res.ok) throw new Error("Failed to delete block");
}
