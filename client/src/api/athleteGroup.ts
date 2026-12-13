import type { AthleteMembership } from "@/shared/types/membership";
import { env } from "@/env/env";

const API = `${env.apiUrl}/athlete-groups`;

export const getAllAthleteGroups = async () => {
  const res = await fetch(API);
  return res.json();
};

/** Every membership period of an athlete, newest first (active and ended). */
export const getMembershipHistory = async (athleteId: string): Promise<AthleteMembership[]> => {
  const res = await fetch(`${API}?athleteId=${athleteId}&history=true`);
  if (!res.ok) throw new Error("Failed to load membership history");
  return res.json();
};

/** End every active membership and optionally join another group (null = independent work). */
export const transferAthlete = async (athleteId: string, toGroupId: string | null, reason?: string) => {
  const res = await fetch(`${API}/transfer`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ athleteId, toGroupId, reason }),
  });
  if (!res.ok) throw new Error("Failed to transfer athlete");
  return res.json();
};

/** Correct when a membership started (YYYY-MM-DD). Throws with the server's code: "after_end" | "overlap". */
export const updateMembershipStart = async (id: string, joinedAt: string): Promise<AthleteMembership> => {
  const res = await fetch(`${API}/${id}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ joinedAt }),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.code || err.message || "Failed to update start date");
  }
  return res.json();
};

export const getAthleteGroupsByAthleteId = async (athleteId: string) => {
  const res = await fetch(`${API}?athleteId=${athleteId}`);
  return res.json();
};

export const getAthleteGroupsByGroupId = async (groupId: string) => {
  const res = await fetch(`${API}?groupId=${groupId}`);
  if (!res.ok) throw new Error("Failed to load group members");
  return res.json();
};

/** The current members of a group as full athlete records, in ONE request. */
export const getGroupMembers = async (groupId: string) => {
  const res = await fetch(`${API}/group/${encodeURIComponent(groupId)}`);
  if (!res.ok) throw new Error("Failed to load group members");
  return res.json();
};

export const createAthleteGroup = async (data: {
  athleteId: string;
  groupId: string;
}) => {
  const res = await fetch(API, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify(data),
  });

  if (!res.ok) {
    const err = await res.json();
    throw new Error(err.message || "Failed to create relation");
  }

  return res.json();
};

export const deleteAthleteGroup = async (id: string) => {
  await fetch(`${API}/${id}`, {
    method: "DELETE",
  });
};
