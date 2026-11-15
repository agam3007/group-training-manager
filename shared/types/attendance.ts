/** ATTENDED / LATE count as present, MISSED as absent; EXCUSED is out of the denominator (with a reason). */
export type AttendanceStatus = "ATTENDED" | "LATE" | "MISSED" | "EXCUSED";
export type AttendanceReason = "sick" | "injured" | "travel" | "other";

export interface Attendance {
  id: string;
  eventId: string;
  athleteId: string;
  status: AttendanceStatus;
  reason?: AttendanceReason; // EXCUSED only
  note?: string;
  isVerified: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export interface AttendanceRecord {
  athleteId: string;
  status: AttendanceStatus;
  reason?: AttendanceReason;
  note?: string;
  isVerified?: boolean;
}

export interface AthleteCompliance {
  athleteId: string;
  athleteName: string;
  sessionsAssigned: number;
  sessionsAttended: number;
  compliancePercentage: number;
  lastSevenDays: {
    attended: number;
    missed: number;
    sick: number;
    injured: number;
  };
}
