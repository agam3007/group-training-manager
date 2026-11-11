import type { Staff, StaffAssignment, StaffDocument } from "@/shared/types";

const DAY_MS = 86_400_000;

export const STAFF_ROLES = ["coach", "instructor", "assistant", "professional", "admin"] as const;
export const EMPLOYMENT_TYPES = ["employee", "freelance", "volunteer"] as const;
export const ASSIGNMENT_ROLES = ["responsible", "instructor", "assistant"] as const;
export const STAFF_DOC_TYPES = ["contract", "certification", "id", "insurance", "background", "other"] as const;

/** Suggested areas of responsibility (free text is allowed too). */
export const RESPONSIBILITY_SUGGESTIONS = [
  "pool_safety",
  "youth_coordination",
  "competitions",
  "equipment",
  "intake",
  "parents_contact",
];

/** Suggested areas are stored as keys; show their translation, custom text as typed. */
export const areaLabel = (t: (k: string) => string, key: string) => {
  const label = t(`st.area.${key}`);
  return label === `st.area.${key}` ? key : label;
};

export const activeAssignments = (s: Staff): StaffAssignment[] => s.assignments.filter((a) => !a.to);

export type DocState = "valid" | "soon" | "expired" | "missing";

export function docState(doc: StaffDocument | undefined): DocState {
  if (!doc) return "missing";
  if (!doc.expiresAt) return "valid";
  const left = (new Date(doc.expiresAt).getTime() - Date.now()) / DAY_MS;
  return left < 0 ? "expired" : left <= 30 ? "soon" : "valid";
}

/** What needs the manager's attention: no contract on file, or a document that expired / expires soon. */
export function docAlerts(s: Staff): { missingContract: boolean; expired: number; soon: number } {
  const contract = s.documents
    .filter((d) => d.type === "contract")
    .sort((a, b) => (b.signedAt ?? "").localeCompare(a.signedAt ?? ""))[0];
  return {
    missingContract: s.employmentType !== "volunteer" && !contract,
    expired: s.documents.filter((d) => docState(d) === "expired").length,
    soon: s.documents.filter((d) => docState(d) === "soon").length,
  };
}

export const monthKey = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;

export const shiftMonth = (month: string, by: number) => {
  const [y, m] = month.split("-").map(Number);
  return monthKey(new Date(y, m - 1 + by, 1));
};

export const formatHours = (h: number) => (Number.isInteger(h) ? String(h) : h.toFixed(1));
