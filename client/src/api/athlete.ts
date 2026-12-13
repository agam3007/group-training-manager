import { env } from "@/env/env";
import type { Athlete, AthleteAnalytics } from "@/shared/types";

const API = `${env.apiUrl}/athletes`;

export const getAthletes = async () => {
  const res = await fetch(API);

  return res.json();
};

export const getAthlete = async (id: string) => {
  const res = await fetch(`${API}/${id}`);
  return res.json();
};

export const createAthlete = async (data: Partial<Athlete>) => {
  const res = await fetch(API, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify(data),
  });

  return res.json();
};

export const updateAthlete = async (id: string, data: Partial<Athlete>) => {
  const res = await fetch(`${API}/${id}`, {
    method: "PUT",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify(data),
  });

  return res.json();
};

export const deleteAthlete = async (id: string) => {
  await fetch(`${API}/${id}`, {
    method: "DELETE",
  });
};

/** The athlete stops: becomes inactive, group memberships end, nothing is deleted. */
export const leaveAthlete = async (id: string, reason: string, date?: string): Promise<Athlete> => {
  const res = await fetch(`${API}/${id}/leave`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ reason, date }),
  });
  if (!res.ok) throw new Error("Failed to mark athlete as left");
  return res.json();
};

export const reactivateAthlete = async (id: string): Promise<Athlete> => {
  const res = await fetch(`${API}/${id}/reactivate`, { method: "POST" });
  if (!res.ok) throw new Error("Failed to reactivate athlete");
  return res.json();
};

export const getAthleteAnalytics = async (id: string): Promise<AthleteAnalytics> => {
  const res = await fetch(`${API}/${id}/analytics`);
  if (!res.ok) throw new Error("Failed to load athlete analytics");
  return res.json();
};
