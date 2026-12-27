import { env } from "@/env/env";
import type { Branch, Exercise, Facility, Professional, Season, TestCatalogEntry } from "@/shared/types";

const API = `${env.apiUrl}/org-settings`;

async function send<T>(url: string, method: string, body?: unknown): Promise<T> {
  const res = await fetch(url, {
    method,
    headers: { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`Request failed: ${method} ${url}`);
  return res.json();
}

/** The same four calls for every list: seasons, branches, test catalog, professionals. */
function list<T extends { id: string }>(path: string) {
  return {
    all: () => send<T[]>(`${API}/${path}`, "GET"),
    create: (data: Omit<T, "id" | "createdAt">) => send<T>(`${API}/${path}`, "POST", data),
    update: (id: string, data: Partial<Omit<T, "id" | "createdAt">>) => send<T>(`${API}/${path}/${encodeURIComponent(id)}`, "PUT", data),
    remove: (id: string) => send<{ message: string }>(`${API}/${path}/${encodeURIComponent(id)}`, "DELETE"),
  };
}

export const seasonsApi = list<Season>("seasons");
export const branchesApi = list<Branch>("branches");
export const facilitiesApi = list<Facility>("facilities");
export const testCatalogApi = list<TestCatalogEntry>("test-catalog");
export const professionalsApi = list<Professional>("professionals");

/** Close the active season (with a snapshot), open the next one, copy the chosen season plans into it. */
export const transitionSeason = (data: { name: string; startDate: string; endDate: string; programIds: string[] }) =>
  send<{ season: Season; copiedPrograms: number }>(`${API}/seasons/transition`, "POST", data);

export const getLoadMethodSetting = () => send<{ method: string }>(`${API}/load`, "GET");
export const setLoadMethodSetting = (method: string) => send<{ method: string }>(`${API}/load`, "PUT", { method });
export const exercisesApi = list<Exercise>("exercises");
