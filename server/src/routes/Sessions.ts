import { Router } from "express";
import { getDoc, upsertDoc, deleteDoc, listDocs } from "../db";
import { validate } from "../validation/middleware";
import { sessionMoveSchema, sessionCancelSchema, sessionDuplicateSchema, sessionExtraSchema, sessionExtraTimeSchema, sessionWorkoutSchema, sessionAthletePlanSchema, sessionReportSchema, sessionFeedbackSchema, sessionSplitSchema, sessionVariantSchema } from "../validation/schemas";
import { getOccurrences, postponedAfterMove, resolveOccurrence } from "../services/occurrenceService";
import { logger } from "../utils/logger";
import { saveOccurrenceWorkout } from "../services/sessionWorkoutService";
import { saveSessionFeedback, removeSessionFeedback } from "../services/sessionFeedbackService";
import { emptySplit, getSplit, saveSplit, snapshotOf } from "../services/splitService";
import type { SessionException, SessionAthletePlan, SessionReport } from "@shared/types";

const router = Router();

// GET /sessions/range?start=ISO&end=ISO[&groupId=]
router.get("/range", async (req, res) => {
  const { start, end, groupId, athleteId, postponed } = req.query;
  const s = new Date(String(start));
  const e = new Date(String(end));
  if (!start || !end || isNaN(s.getTime()) || isNaN(e.getTime())) {
    return res.status(400).json({ message: "start and end query params are required (ISO dates)" });
  }
  try {
    res.json(
      await getOccurrences(s, e, {
        groupId: groupId ? String(groupId) : undefined,
        athleteId: athleteId ? String(athleteId) : undefined,
        includePostponed: postponed === "1",
      })
    );
  } catch (err) {
    logger.error("GET /sessions/range failed: " + err);
    res.status(500).json({ message: "Failed to load sessions" });
  }
});

// POST /sessions/bulk-cancel { ids: string[], note? } - cancel many occurrences at once (holiday, closed facility, weather)
router.post("/bulk-cancel", async (req, res) => {
  const ids: unknown = req.body?.ids;
  if (!Array.isArray(ids) || ids.length === 0 || ids.length > 500 || ids.some((i) => typeof i !== "string")) {
    return res.status(400).json({ message: "ids (1-500 occurrence ids) are required" });
  }
  const note = typeof req.body.note === "string" ? req.body.note : undefined;
  let cancelled = 0;
  let skipped = 0;
  for (const id of ids as string[]) {
    const occ = await resolveOccurrence(id);
    const existing = await getDoc("session_exceptions", id);
    if (!occ || existing?.kind === "cancel") {
      skipped++;
      continue;
    }
    const exc: SessionException = {
      id,
      kind: "cancel",
      groupId: occ.group.id,
      originalStartTime: occ.start.toISOString(),
      note,
      createdAt: new Date().toISOString(),
    };
    await upsertDoc("session_exceptions", id, exc);
    cancelled++;
  }
  logger.info(`Bulk cancel: ${cancelled} cancelled, ${skipped} skipped`);
  res.json({ cancelled, skipped });
});

// PUT /sessions/:id/cancel — cancel one occurrence of a recurring group session
router.put("/:id/cancel", validate(sessionCancelSchema), async (req, res) => {
  const id = String(req.params.id);
  const occ = await resolveOccurrence(id);
  if (!occ) return res.status(404).json({ message: "Session not found", error: { code: "NOT_FOUND" } });

  const exc: SessionException = {
    id,
    kind: "cancel",
    groupId: occ.group.id,
    originalStartTime: occ.start.toISOString(),
    note: req.body.note,
    createdAt: new Date().toISOString(),
  };
  await upsertDoc("session_exceptions", id, exc);
  logger.info(`Session cancelled: ${id}`);
  res.json(exc);
});

// PUT /sessions/:id/move — one-time change of date/time (id stays, so attendance stays attached)
router.put("/:id/move", validate(sessionMoveSchema), async (req, res) => {
  const id = String(req.params.id);
  const occ = await resolveOccurrence(id);
  if (!occ) return res.status(404).json({ message: "Session not found", error: { code: "NOT_FOUND" } });

  const start = new Date(req.body.startTime);
  const end = new Date(req.body.endTime);
  if (end <= start) return res.status(400).json({ message: "endTime must be after startTime" });

  // where it was until now (an earlier move, or its slot): moved after that time passed = missed and postponed
  const before = await getDoc("session_exceptions", id);
  const moved = before?.kind === "move" && before.startTime && before.endTime;
  const postponedFrom = postponedAfterMove(
    { start: moved ? new Date(before.startTime) : occ.start, end: moved ? new Date(before.endTime) : occ.end, postponedFrom: moved ? before.postponedFrom : undefined },
    start
  );
  const exc: SessionException = {
    id,
    kind: "move",
    groupId: occ.group.id,
    originalStartTime: occ.start.toISOString(),
    startTime: start.toISOString(),
    endTime: end.toISOString(),
    note: req.body.note,
    postponedFrom,
    createdAt: new Date().toISOString(),
  };
  await upsertDoc("session_exceptions", id, exc);
  logger.info(`Session moved: ${id}`);
  res.json(exc);
});

// POST /sessions/extra — add a one-off session to a group
router.post("/extra", validate(sessionExtraSchema), async (req, res) => {
  const { groupId, athleteId, startTime, endTime, title, note, timeOfDay, sports } = req.body;
  if (groupId) {
    const group = (await listDocs("groups")).find((g: any) => g.id === groupId);
    if (!group) return res.status(404).json({ message: "Group not found", error: { code: "NOT_FOUND" } });
  } else if (!(await getDoc("athletes", athleteId))) {
    return res.status(404).json({ message: "Athlete not found", error: { code: "NOT_FOUND" } });
  }
  const start = new Date(startTime);
  const end = new Date(endTime);
  if (end <= start) return res.status(400).json({ message: "endTime must be after startTime" });

  const exc: SessionException = {
    id: `extra-${crypto.randomUUID()}`,
    kind: "extra",
    groupId,
    athleteId,
    startTime: start.toISOString(),
    endTime: end.toISOString(),
    title,
    timeOfDay: athleteId ? timeOfDay : undefined,
    sports: sports?.length ? sports : undefined,
    note,
    createdAt: new Date().toISOString(),
  };
  await upsertDoc("session_exceptions", exc.id, exc);
  logger.info(`Extra session created for ${groupId ? `group ${groupId}` : `athlete ${athleteId}`}`);
  res.status(201).json(exc);
});

// POST /sessions/:id/duplicate { targets: [{ startTime, endTime, timeOfDay? }] } - copies of one session as one-off
// sessions of the same group / athlete: title, sports, the workout (with its notes and plan) and the levels / lanes /
// place. Not copied: who comes on which day, one-time athlete moves and substitute coaches (they belong to that date).
router.post("/:id/duplicate", validate(sessionDuplicateSchema), async (req, res) => {
  const id = String(req.params.id);
  const exc = await getDoc("session_exceptions", id);
  let groupId: string | undefined;
  let athleteId: string | undefined;
  let around: Date;
  if (exc?.kind === "extra") {
    groupId = exc.groupId || undefined;
    athleteId = exc.athleteId || undefined;
    around = new Date(exc.startTime);
  } else {
    const occ = await resolveOccurrence(id);
    if (!occ) return res.status(404).json({ message: "Session not found", error: { code: "NOT_FOUND" } });
    groupId = occ.group.id;
    around = occ.start;
  }
  // the session as the board shows it (a moved session is found within two weeks of its slot)
  const span = 14 * 24 * 3600 * 1000;
  const list = await getOccurrences(new Date(around.getTime() - span), new Date(around.getTime() + span), athleteId ? { athleteId } : { groupId });
  const src = list.find((o) => o.id === id);
  if (!src) return res.status(404).json({ message: "Session not found", error: { code: "NOT_FOUND" } });
  const split = await getSplit(id);

  const created: SessionException[] = [];
  for (const target of req.body.targets as { startTime: string; endTime: string; timeOfDay?: SessionException["timeOfDay"] }[]) {
    const start = new Date(target.startTime);
    const end = new Date(target.endTime);
    if (end <= start) return res.status(400).json({ message: "endTime must be after startTime" });
    const copy: SessionException = {
      id: `extra-${crypto.randomUUID()}`,
      kind: "extra",
      groupId,
      athleteId,
      startTime: start.toISOString(),
      endTime: end.toISOString(),
      title: src.title,
      timeOfDay: athleteId ? target.timeOfDay : undefined,
      sports: src.sports?.length ? src.sports : undefined,
      createdAt: new Date().toISOString(),
    };
    await upsertDoc("session_exceptions", copy.id, copy);
    if (src.plannedTraining) {
      await saveOccurrenceWorkout({ occurrenceId: copy.id, groupId: groupId ?? null, athleteId: athleteId ?? null, start, end, training: src.plannedTraining });
    }
    if (split) {
      await saveSplit({ ...split, id: copy.id, attend: undefined, moves: [], coachId: undefined, levelCoaches: undefined });
    }
    created.push(copy);
  }
  logger.info(`Session ${id} duplicated ${created.length}x`);
  res.status(201).json(created);
});

// PUT /sessions/extra/:id - change the time of a one-off session (drag on the board)
router.put("/extra/:id", validate(sessionExtraTimeSchema), async (req, res) => {
  const id = String(req.params.id);
  const existing = await getDoc("session_exceptions", id);
  if (!existing || existing.kind !== "extra") {
    return res.status(404).json({ message: "Extra session not found", error: { code: "NOT_FOUND" } });
  }
  const start = new Date(req.body.startTime);
  const end = new Date(req.body.endTime);
  if (end <= start) return res.status(400).json({ message: "endTime must be after startTime" });
  const updated: SessionException = { ...existing, startTime: start.toISOString(), endTime: end.toISOString() };
  // moved after its time (its day, with no exact hour) had passed = missed and postponed
  const postponedFrom = postponedAfterMove({ start: new Date(existing.startTime), end: new Date(existing.endTime), untimed: !!existing.timeOfDay, postponedFrom: existing.postponedFrom }, start);
  if (postponedFrom) updated.postponedFrom = postponedFrom;
  else delete updated.postponedFrom;
  // a personal session can switch between an exact hour and a part of the day; omitted = keep what it was
  if (req.body.timeOfDay === null || (req.body.timeOfDay && !existing.athleteId)) delete updated.timeOfDay;
  else if (req.body.timeOfDay) updated.timeOfDay = req.body.timeOfDay;
  if (req.body.sports) {
    if (req.body.sports.length) updated.sports = req.body.sports;
    else delete updated.sports;
  }
  await upsertDoc("session_exceptions", id, updated);
  res.json(updated);
});

// PUT /sessions/:id/workout - write / replace the workout of ONE session (copy of the training)
router.put("/:id/workout", validate(sessionWorkoutSchema), async (req, res) => {
  const id = String(req.params.id);
  let groupId: string | null;
  let athleteId: string | null = null;
  let start: Date;
  let end: Date;
  const exc = await getDoc("session_exceptions", id);
  if (exc?.kind === "extra") {
    groupId = exc.groupId ?? null;
    athleteId = exc.athleteId ?? null;
    start = new Date(exc.startTime);
    end = new Date(exc.endTime);
  } else {
    const occ = await resolveOccurrence(id);
    if (!occ) return res.status(404).json({ message: "Session not found", error: { code: "NOT_FOUND" } });
    groupId = occ.group.id;
    start = occ.start;
    end = occ.end;
  }

  const assignment = await saveOccurrenceWorkout({ occurrenceId: id, groupId, athleteId, start, end, training: req.body.training });
  logger.info(`Workout set for session ${id}`);
  res.json(assignment);
});

// DELETE /sessions/:id/workout - remove the workout of one session
router.delete("/:id/workout", async (req, res) => {
  const id = String(req.params.id);
  const assignmentId = `occ-${id}`;
  const existing = await getDoc("training_assignments", assignmentId);
  if (!existing) return res.status(404).json({ message: "No workout on this session", error: { code: "NOT_FOUND" } });
  await deleteDoc("training_assignments", assignmentId);
  res.json({ message: "Workout removed" });
});

// PUT /sessions/:id/feedback { athleteId?, status?, rpe?, rating?, tags?, note? } - feedback after a session: on the whole
// session, or on one athlete in it. Replaces the previous one.
router.put("/:id/feedback", validate(sessionFeedbackSchema), async (req, res) => {
  const ok = await saveSessionFeedback(String(req.params.id), req.body);
  if (!ok) return res.status(404).json({ message: "Session or athlete not found", error: { code: "NOT_FOUND" } });
  res.json({ message: "Saved" });
});

// DELETE /sessions/:id/feedback[?athleteId=]
router.delete("/:id/feedback", async (req, res) => {
  await removeSessionFeedback(String(req.params.id), req.query.athleteId ? String(req.query.athleteId) : undefined);
  res.json({ message: "Deleted" });
});

// PUT /sessions/:id/athletes/:athleteId - an athlete's personal version of ONE group session
router.put("/:id/athletes/:athleteId", validate(sessionAthletePlanSchema), async (req, res) => {
  const id = String(req.params.id);
  const athleteId = String(req.params.athleteId);

  // the session must exist and be a group session (regular / moved occurrence, or a group extra)
  const exc = await getDoc("session_exceptions", id);
  const isGroupSession = exc?.kind === "extra" ? !!exc.groupId : !!(await resolveOccurrence(id));
  if (!isGroupSession) return res.status(404).json({ message: "Group session not found", error: { code: "NOT_FOUND" } });
  if (!(await getDoc("athletes", athleteId))) {
    return res.status(404).json({ message: "Athlete not found", error: { code: "NOT_FOUND" } });
  }

  const { mode, scale, note, training } = req.body;
  if (mode === "replaced" && !training) {
    return res.status(400).json({ message: "A replaced session needs the athlete's own workout (training)" });
  }
  const planId = `${id}__${athleteId}`;
  const existing = await getDoc("session_athlete_plans", planId);
  const plan: SessionAthletePlan = {
    id: planId,
    occurrenceId: id,
    athleteId,
    mode,
    scale: mode === "adapted" ? (scale ?? 100) : undefined,
    note: note || undefined,
    training:
      mode === "replaced"
        ? {
            id: training.id,
            title: training.title ?? "",
            description: training.description ?? "",
            type: training.type,
            steps: training.steps ?? [],
            notes: training.notes ?? "",
            duration: training.duration,
            creationDate: training.creationDate ?? new Date().toISOString(),
          }
        : undefined,
    createdAt: existing?.createdAt ?? new Date().toISOString(),
  };
  await upsertDoc("session_athlete_plans", planId, plan);
  logger.info(`Athlete plan ${mode} for ${athleteId} on ${id}`);
  res.json(plan);
});

// DELETE /sessions/:id/athletes/:athleteId - back to the plain group workout
router.delete("/:id/athletes/:athleteId", async (req, res) => {
  const planId = `${String(req.params.id)}__${String(req.params.athleteId)}`;
  if (!(await getDoc("session_athlete_plans", planId))) {
    return res.status(404).json({ message: "No personal plan", error: { code: "NOT_FOUND" } });
  }
  await deleteDoc("session_athlete_plans", planId);
  res.json({ message: "Personal plan removed" });
});

// GET /sessions/:id/report — null when none
router.get("/:id/report", async (req, res) => {
  res.json((await getDoc("session_reports", String(req.params.id))) ?? null);
});

// PUT /sessions/:id/report — manual execution report (done / modified / not done)
router.put("/:id/report", validate(sessionReportSchema), async (req, res) => {
  const id = String(req.params.id);
  const exc = await getDoc("session_exceptions", id);
  const known = exc ? true : !!(await resolveOccurrence(id));
  if (!known) return res.status(404).json({ message: "Session not found", error: { code: "NOT_FOUND" } });
  // the attendance screen sets only the status: keep the RPE and note written in the feedback form
  const existing = (await getDoc("session_reports", id)) as SessionReport | null;
  const report: SessionReport = {
    ...existing,
    id,
    status: req.body.status,
    source: "manual",
    updatedAt: new Date().toISOString(),
  };
  await upsertDoc("session_reports", id, report);
  res.json(report);
});

// DELETE /sessions/:id/report — clears the status; an RPE or note from the feedback form stays
router.delete("/:id/report", async (req, res) => {
  const id = String(req.params.id);
  const existing = (await getDoc("session_reports", id)) as SessionReport | null;
  if (!existing) {
    return res.status(404).json({ message: "No report", error: { code: "NOT_FOUND" } });
  }
  if (existing.rpe || existing.note) await upsertDoc("session_reports", id, { ...existing, status: undefined, updatedAt: new Date().toISOString() });
  else await deleteDoc("session_reports", id);
  res.json({ message: "Report removed" });
});

// DELETE /sessions/:id/exception — undo a cancel/move, or delete an extra session
router.delete("/:id/exception", async (req, res) => {
  const id = String(req.params.id);
  const existing = await getDoc("session_exceptions", id);
  if (!existing) return res.status(404).json({ message: "Exception not found", error: { code: "NOT_FOUND" } });
  await deleteDoc("session_exceptions", id);
  res.json({ message: "Exception removed" });
});

// ---- levels (sub-groups) and lanes of one group session ----

/** a group session = a regular / moved occurrence, or a group extra */
async function isGroupSession(id: string) {
  const exc = await getDoc("session_exceptions", id);
  return exc?.kind === "extra" ? !!exc.groupId : !!(await resolveOccurrence(id));
}

// GET /sessions/:id/split
router.get("/:id/split", async (req, res) => {
  const id = String(req.params.id);
  res.json((await getSplit(id)) ?? emptySplit(id));
});

// PUT /sessions/:id/split { facilityId?, place?, lanes?, moves? } - lanes / pool / one-off athlete moves of THIS session (variants have their own route)
router.put("/:id/split", validate(sessionSplitSchema), async (req, res) => {
  const id = String(req.params.id);
  if (!(await isGroupSession(id))) return res.status(404).json({ message: "Group session not found", error: { code: "NOT_FOUND" } });
  const split = (await getSplit(id)) ?? emptySplit(id);
  const { facilityId, place, perLane, coachId, levelCoaches, attend, lanes, moves } = req.body;
  if (facilityId !== undefined) split.facilityId = facilityId || undefined;
  if (place !== undefined) split.place = place?.trim() || undefined;
  if (coachId !== undefined) split.coachId = coachId || undefined;
  if (levelCoaches !== undefined) {
    const clean = Object.fromEntries(Object.entries(levelCoaches as Record<string, string>).filter(([, v]) => v));
    split.levelCoaches = Object.keys(clean).length ? clean : undefined;
  }
  if (attend !== undefined) {
    // a patch, so two sessions changed together (a one-time move of day) never overwrite each other
    const next: Record<string, boolean> = { ...(split.attend ?? {}) };
    for (const [athleteId, v] of Object.entries(attend as Record<string, boolean | null>)) {
      if (v === null) delete next[athleteId];
      else next[athleteId] = v;
    }
    split.attend = Object.keys(next).length ? next : undefined;
  }
  if (perLane !== undefined) split.perLane = perLane.length ? [...new Set(perLane as string[])] : undefined;
  if (lanes !== undefined) {
    split.lanes = Object.fromEntries(Object.entries(lanes as Record<string, number[]>).filter(([, l]) => l.length));
  }
  if (moves !== undefined) split.moves = moves;
  res.json(await saveSplit(split));
});

// PUT /sessions/:id/split/variants/:divisionId/:subgroupId - what one level does in this session
router.put("/:id/split/variants/:divisionId/:subgroupId", validate(sessionVariantSchema), async (req, res) => {
  const id = String(req.params.id);
  const divisionId = String(req.params.divisionId);
  const subgroupId = String(req.params.subgroupId);
  if (!(await isGroupSession(id))) return res.status(404).json({ message: "Group session not found", error: { code: "NOT_FOUND" } });
  const { mode, scale, note, training, lane } = req.body;
  if (mode === "replaced" && !training) {
    return res.status(400).json({ message: "A replaced level needs its own workout (training)" });
  }
  const split = (await getSplit(id)) ?? emptySplit(id);
  split.variants = split.variants.filter((v) => !(v.divisionId === divisionId && v.subgroupId === subgroupId && (v.lane ?? null) === (lane ?? null)));
  split.variants.push({
    divisionId,
    subgroupId,
    ...(lane ? { lane } : {}),
    mode,
    scale: mode === "scaled" ? (scale ?? 100) : undefined,
    note: note || undefined,
    training: mode === "replaced" ? snapshotOf(training) : undefined,
  });
  logger.info(`Level variant ${mode} for ${subgroupId} on ${id}`);
  res.json(await saveSplit(split));
});

// DELETE /sessions/:id/split/variants/:divisionId/:subgroupId[?lane=n] - back to the base workout (a lane: back to its level's)
router.delete("/:id/split/variants/:divisionId/:subgroupId", async (req, res) => {
  const id = String(req.params.id);
  const split = await getSplit(id);
  if (!split) return res.json(emptySplit(id));
  const lane = req.query.lane ? Number(req.query.lane) : null;
  split.variants = split.variants.filter(
    (v) => !(v.divisionId === String(req.params.divisionId) && v.subgroupId === String(req.params.subgroupId) && (v.lane ?? null) === lane)
  );
  res.json(await saveSplit(split));
});

// DELETE /sessions/:id/split - drop every level / lane override of this session
router.delete("/:id/split", async (req, res) => {
  await deleteDoc("session_splits", String(req.params.id));
  res.json({ message: "Split removed" });
});

export default router;
