/** One period of an athlete in a group. Active = leftAt is null. No active membership = independent work. */
export interface AthleteMembership {
  id: string;
  athleteId: string;
  groupId: string;
  joinedAt: string; // ISO
  leftAt: string | null;
  endReason: string | null; // transfer | removed | independent | free text
}
