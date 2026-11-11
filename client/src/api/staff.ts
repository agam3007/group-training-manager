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

export async function deleteStaff(id: string): Promise<void> {
  const res = await fetch(`${API}/${id}`, { method: "DELETE" });
  if (!res.ok) throw new Error("Failed to delete staff member");
}
