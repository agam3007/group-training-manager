export type StaffRole = "coach" | "instructor" | "assistant" | "professional" | "admin";
export type EmploymentType = "employee" | "freelance" | "volunteer";
export type AssignmentRole = "responsible" | "instructor" | "assistant";
export type StaffDocumentType = "contract" | "certification" | "id" | "insurance" | "background" | "other";

/** A staff member's role in one group. `slots` = indexes of the group's weekly sessions (null = all). */
export interface StaffAssignment {
  id: string;
  groupId: string;
  role: AssignmentRole;
  slots: number[] | null;
  from: string; // YYYY-MM-DD
  to: string | null; // null = still active; ended assignments stay as history
}

/** Hours that cannot be derived from recorded sessions (a substitution, a workshop...). */
export interface StaffManualHours {
  id: string;
  date: string; // YYYY-MM-DD
  hours: number;
  note?: string;
}

/** Contract / certification / ID. Metadata only: files are not stored yet. */
export interface StaffDocument {
  id: string;
  type: StaffDocumentType;
  title?: string;
  signedAt?: string;
  expiresAt?: string;
  note?: string;
}

export interface Staff {
  id: string;
  name: string;
  role: StaffRole;
  active: boolean;

  phone?: string;
  email?: string;
  startDate?: string;
  birthDate?: string; // YYYY-MM-DD
  employmentType?: EmploymentType;
  hourlyRate?: number;
  emergencyName?: string;
  emergencyPhone?: string;
  notes?: string;

  responsibilities: string[];
  assignments: StaffAssignment[];
  manualHours: StaffManualHours[];
  documents: StaffDocument[];
  /** manager's written summary per month, keyed "YYYY-MM" */
  monthlyNotes: Record<string, string>;
}

/** List item: the staff member plus the current month's numbers. */
export interface StaffListItem extends Staff {
  monthHours: number;
  monthSessions: number;
}

export interface StaffSessionRow {
  eventId: string;
  date: string; // ISO
  groupId: string;
  hours: number;
  attendanceRate: number | null;
}

export interface StaffMonthTotals {
  month: string; // YYYY-MM
  sessions: number;
  hours: number; // from recorded sessions
  manualHours: number;
}

export interface StaffSummary {
  month: string;
  sessions: StaffSessionRow[];
  byGroup: { groupId: string; sessions: number; hours: number }[];
  manual: StaffManualHours[];
  totals: StaffMonthTotals;
  history: StaffMonthTotals[]; // last 6 months ending at `month`
  attendanceRate: number | null;
  note: string;
}
