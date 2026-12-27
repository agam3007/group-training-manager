/**
 * Workout library statistics (wireframe library.html): uses of each workout and the coach's feedback on them.
 * A "use" is a training assignment of the workout whose time has passed. Feedback is one document per session
 * (app_settings, id `wfb-<occurrenceId>`). A workout is "successful" when it has enough ratings with a high average.
 */
import { listDocs, getDoc, upsertDoc, deleteDoc } from "../db";
import type { WorkoutFeedback, LibraryStat, LibraryUse, FeedbackTag } from "@shared/types";

/** thresholds of the "successful" tag */
export const SUCCESS_MIN_AVG = 4.3;
export const SUCCESS_MIN_RATINGS = 3;

const TAGS: FeedbackTag[] = ["flow", "difficulty", "engagement"];
export const feedbackDocId = (occurrenceId: string) => `wfb-${occurrenceId}`;

async function allFeedback(): Promise<WorkoutFeedback[]> {
  return ((await listDocs("app_settings")) as any[]).filter((s) => typeof s.id === "string" && s.id.startsWith("wfb-"));
}

export async function getStats(): Promise<LibraryStat[]> {
  const [assignments, feedback] = await Promise.all([listDocs("training_assignments") as Promise<any[]>, allFeedback()]);
  const now = Date.now();
  const stats = new Map<string, LibraryStat & { sum: number }>();
  const stat = (id: string) => {
    let s = stats.get(id);
    if (!s) stats.set(id, (s = { trainingId: id, uses: 0, ratings: 0, successful: false, sum: 0 }));
    return s;
  };
  for (const a of assignments) {
    if (!a.trainingId || !a.startTime || new Date(a.startTime).getTime() > now) continue;
    const s = stat(a.trainingId);
    s.uses++;
    if (!s.lastUsed || a.startTime > s.lastUsed) s.lastUsed = new Date(a.startTime).toISOString();
  }
  for (const f of feedback) {
    if (!f.trainingId) continue; // a rated session with no workout
    const s = stat(f.trainingId);
    s.ratings++;
    s.sum += f.rating;
  }
  return [...stats.values()].map(({ sum, ...s }) => {
    const avg = s.ratings ? Math.round((sum / s.ratings) * 10) / 10 : undefined;
    return { ...s, avgRating: avg, successful: !!avg && avg >= SUCCESS_MIN_AVG && s.ratings >= SUCCESS_MIN_RATINGS };
  });
}

/** Past uses of one workout, newest first, with the feedback given. */
export async function getUses(trainingId: string): Promise<LibraryUse[]> {
  const [assignments, feedback, groups] = await Promise.all([listDocs("training_assignments") as Promise<any[]>, allFeedback(), listDocs("groups") as Promise<any[]>]);
  const byOcc = new Map(feedback.map((f) => [f.occurrenceId, f]));
  const groupName = new Map(groups.map((g) => [g.id, g.name]));
  const now = Date.now();
  return assignments
    .filter((a) => a.trainingId === trainingId && a.startTime && new Date(a.startTime).getTime() <= now)
    .sort((a, b) => String(b.startTime).localeCompare(String(a.startTime)))
    .map((a) => {
      const f = a.occurrenceId ? byOcc.get(a.occurrenceId) : undefined;
      return {
        assignmentId: a.id,
        date: new Date(a.startTime).toISOString(),
        groupName: groupName.get(a.groupId) ?? "",
        feedback: f ? { rating: f.rating, tags: f.tags, note: f.note } : undefined,
      };
    });
}

/** Save the coach's rating of one session; it counts for the library when the session has a workout. */
export async function saveFeedback(occurrenceId: string, rating: number, tags: unknown, note?: string): Promise<WorkoutFeedback> {
  const assignment: any = await getDoc("training_assignments", `occ-${occurrenceId}`);
  const fb: WorkoutFeedback = {
    id: feedbackDocId(occurrenceId),
    occurrenceId,
    trainingId: assignment?.trainingId,
    rating,
    tags: Array.isArray(tags) ? (tags.filter((t) => TAGS.includes(t as FeedbackTag)) as FeedbackTag[]) : [],
    note: note?.trim().slice(0, 500) || undefined,
    at: new Date().toISOString(),
  };
  await upsertDoc("app_settings", fb.id, fb);
  return fb;
}

export const removeFeedback = (occurrenceId: string) => deleteDoc("app_settings", feedbackDocId(occurrenceId));
export const getFeedback = async (occurrenceId: string) => (await getDoc("app_settings", feedbackDocId(occurrenceId))) as WorkoutFeedback | null;
