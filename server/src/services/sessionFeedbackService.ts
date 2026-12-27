/**
 * Feedback after a session, written from the board in one form. It is kept where each part is already read from:
 *  - one athlete (a personal session, or one athlete of a group session): their own feedback, `afb-` in app_settings,
 *    the same document the athlete week reads and writes
 *  - a whole group session: session_reports (status, the coach's RPE estimate, note)
 *  - the rating of the workout (whole or personal session): `wfb-` in app_settings, which feeds the library
 */
import { getDoc, upsertDoc, deleteDoc } from "../db";
import { resolveOccurrence } from "./occurrenceService";
import { feedbackId, writeFeedback } from "./athletePortalService";
import { saveFeedback as saveRating, removeFeedback as removeRating } from "./libraryService";
import type { SessionException, SessionFeedbackBody, SessionReport } from "@shared/types";

/** false when the session or the athlete does not exist */
export async function saveSessionFeedback(id: string, body: SessionFeedbackBody): Promise<boolean> {
  const exc = (await getDoc("session_exceptions", id)) as SessionException | null;
  if (!exc && !(await resolveOccurrence(id))) return false;
  const { status, rpe } = body;
  const note = body.note?.trim() || undefined;
  const athleteId = exc?.athleteId ?? body.athleteId;
  // what was done instead of the plan belongs to "done with changes" only
  const performed = status === "modified" ? body.performed : undefined;

  if (athleteId) {
    if (!(await getDoc("athletes", athleteId))) return false;
    await writeFeedback(athleteId, id, { status, rpe, note, performed });
  } else {
    const report: SessionReport = { id, status, rpe, note, performed, source: "manual", updatedAt: new Date().toISOString() };
    await upsertDoc("session_reports", id, report);
  }

  // one athlete's feedback on a group session does not touch the rating of the group's workout
  if (!athleteId || exc?.athleteId) {
    if (body.rating) await saveRating(id, body.rating, body.tags, note);
    else await removeRating(id);
  }
  return true;
}

export async function removeSessionFeedback(id: string, forAthlete?: string): Promise<void> {
  const exc = (await getDoc("session_exceptions", id)) as SessionException | null;
  const athleteId = exc?.athleteId ?? forAthlete;
  if (athleteId) await deleteDoc("app_settings", feedbackId(id, athleteId));
  else await deleteDoc("session_reports", id);
  if (!athleteId || exc?.athleteId) await removeRating(id);
}
