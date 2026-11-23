/**
 * Publishing a group's week to its athletes (doc 18 step 6).
 * draft     = never published
 * published = what the athletes were given equals what the board shows now
 * pending   = published, then changed ("changes pending")
 */
export type PublicationState = "draft" | "published" | "pending";

export interface WeekPublicationStatus {
  groupId: string;
  groupName: string;
  /** YYYY-MM-DD of the first day of the week (Sunday) */
  weekStart: string;
  state: PublicationState;
  /** sessions that are not cancelled */
  sessions: number;
  /** of those, with a workout written */
  withContent: number;
  /** athletes who would receive it (current members of the group) */
  recipients: number;
  publishedAt?: string;
  /** number of sessions that differ from the published version (pending only) */
  changes?: number;
  /** a week is "ready" when it has sessions and every one of them has a workout */
  ready: boolean;
}

/** What was published, per session: the snapshot the athlete side will read. */
export interface PublishedSession {
  id: string;
  startTime: string;
  endTime: string;
  cancelled: boolean;
  title?: string;
  /** hash of the workout content, to detect later edits */
  contentKey: string;
  training?: unknown;
}

export interface WeekPublication {
  id: string; // `pub-<groupId>-<weekStart>`
  groupId: string;
  weekStart: string;
  publishedAt: string;
  recipients: number;
  sessions: PublishedSession[];
}
