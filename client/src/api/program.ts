import { api } from "./api";
import { env } from "@/env/env";
import type { Program, ProgramWeekContext } from "@/shared/types/periodization";

const PROGRAM_API = "/programs";

export async function getPrograms() {
  const response = await api.get<Program[]>(PROGRAM_API);
  return response.data;
}

export async function getProgramById(id: string) {
  const response = await api.get<Program>(`${PROGRAM_API}/${id}`);
  return response.data;
}

export async function createProgram(program: Omit<Program, "id" | "createdAt">) {
  const response = await api.post<Program>(PROGRAM_API, program);
  return response.data;
}

export async function updateProgram(id: string, program: Partial<Program>) {
  const response = await api.put<Program>(`${PROGRAM_API}/${id}`, program);
  return response.data;
}

export async function deleteProgram(id: string) {
  const response = await api.delete(`${PROGRAM_API}/${id}`);
  return response.data;
}

/** What the season plan says about the week of `date` (YYYY-MM-DD) for a group / athlete. */
export async function getProgramContext(ownerType: "group" | "athlete", ownerId: string, date: string) {
  // fetch, not axios: only fetch carries the sign-in token and the selected tenant (auth/attachAuth.ts)
  const q = new URLSearchParams({ ownerType, ownerId, date });
  const res = await fetch(`${env.apiUrl}${PROGRAM_API}/context?${q}`);
  if (!res.ok) throw new Error("Failed to load program context");
  return (await res.json()) as ProgramWeekContext[];
}
