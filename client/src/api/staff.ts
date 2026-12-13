import { env } from "@/env/env";
import type { Staff, StaffListItem, StaffSummary } from "@/shared/types";

const API = `${env.apiUrl}/staff`;

export async function getStaffList(): Promise<StaffListItem[]> {
  const res = await fetch(API);
  if (!res.ok) throw new Error("Failed to load staff");
  return res.json();
}

export async function getStaff(id: string): Promise<Staff> {
  const res = await fetch(`${API}/${id}`);
  if (!res.ok) throw new Error("Failed to load staff member");
  return res.json();
}

export async function getStaffSummary(id: string, month: string): Promise<StaffSummary> {
  const res = await fetch(`${API}/${id}/summary?month=${month}`);
  if (!res.ok) throw new Error("Failed to load staff summary");
  return res.json();
}

export async function createStaff(data: Partial<Staff>): Promise<Staff> {
  const res = await fetch(API, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
  if (!res.ok) throw new Error("Failed to create staff member");
  return res.json();
}

export async function updateStaff(id: string, data: Partial<Staff>): Promise<Staff> {
  const res = await fetch(`${API}/${id}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
  if (!res.ok) throw new Error("Failed to update staff member");
  return res.json();
}

const todayStr = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

/**
 * Makes sure a staff member has an ACTIVE assignment in the group, so their hours and the session staffing count it
 * (being the group's coach or a level's instructor is not enough on its own). Does nothing when one already exists.
 */
export async function ensureGroupAssignment(staffId: string, groupId: string, role: "responsible" | "instructor") {
  const member = await getStaff(staffId);
  const today = todayStr();
  if ((member.assignments ?? []).some((a) => a.groupId === groupId && (!a.to || a.to >= today))) return false;
  await updateStaff(staffId, {
    assignments: [...(member.assignments ?? []), { id: Date.now().toString(), groupId, role, slots: null, from: today, to: null }],
  });
  return true;
}

export async function deleteStaff(id: string): Promise<void> {
  const res = await fetch(`${API}/${id}`, { method: "DELETE" });
  if (!res.ok) throw new Error("Failed to delete staff member");
}
