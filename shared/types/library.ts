/** The coach's feedback on a workout after a session used it (wireframe library.html): stars, tags, a short note. */
export type FeedbackTag = "flow" | "difficulty" | "engagement";

export interface WorkoutFeedback {
  id: string; // `wfb-<occurrenceId>`
  occurrenceId: string;
  trainingId?: string; // unset: the session had no workout
  rating: number; // 1-5
  tags: FeedbackTag[];
  note?: string;
  at: string;
}

/** Per workout of the library: how often it was used and how it was rated. */
export interface LibraryStat {
  trainingId: string;
  uses: number;
  ratings: number;
  avgRating?: number;
  /** high average over enough ratings (see server/src/services/libraryService.ts) */
  successful: boolean;
  lastUsed?: string;
}

/** One past use of a workout, with the feedback the coach gave (if any). */
export interface LibraryUse {
  assignmentId: string;
  date: string; // ISO
  groupName: string;
  feedback?: Pick<WorkoutFeedback, "rating" | "tags" | "note">;
}
