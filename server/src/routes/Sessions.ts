import { Router } from "express";
import { getDoc, upsertDoc, deleteDoc, listDocs } from "../db";
import { validate } from "../validation/middleware";
import { sessionMoveSchema, sessionCancelSchema, sessionExtraSchema, sessionExtraTimeSchema, sessionWorkoutSchema } from "../validation/schemas";
import { getOccurrences, resolveOccurrence } from "../services/occurrenceService";
import { logger } from "../utils/logger";
import type { SessionException } from "@shared/types";

const router = Router();

// GET /sessions/range?start=ISO&end=ISO[&groupId=]
router.get("/range", async (req, res) => {
  const { start, end, groupId } = req.query;
  const s = new Date(String(start));
  const e = new Date(String(end));
  if (!start || !end || isNaN(s.getTime()) || isNaN(e.getTime())) {
    return res.status(400).json({ message: "start and end query params are required (ISO dates)" });
  }
  try {
    res.json(await getOccurrences(s, e, groupId ? String(groupId) : undefined));
  } catch (err) {
    logger.error("GET /sessions/range failed: " + err);
    res.status(500).json({ message: "Failed to load sessions" });
  }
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

  const exc: SessionException = {
    id,
    kind: "move",
    groupId: occ.group.id,
    originalStartTime: occ.start.toISOString(),
    startTime: start.toISOString(),
    endTime: end.toISOString(),
    note: req.body.note,
    createdAt: new Date().toISOString(),
  };
  await upsertDoc("session_exceptions", id, exc);
  logger.info(`Session moved: ${id}`);
  res.json(exc);
});

// POST /sessions/extra — add a one-off session to a group
router.post("/extra", validate(sessionExtraSchema), async (req, res) => {
  const { groupId, startTime, endTime, title, note } = req.body;
  const group = (await listDocs("groups")).find((g: any) => g.id === groupId);
  if (!group) return res.status(404).json({ message: "Group not found", error: { code: "NOT_FOUND" } });
  const start = new Date(startTime);
  const end = new Date(endTime);
  if (end <= start) return res.status(400).json({ message: "endTime must be after startTime" });

  const exc: SessionException = {
    id: `extra-${crypto.randomUUID()}`,
    kind: "extra",
    groupId,
    startTime: start.toISOString(),
    endTime: end.toISOString(),
    title,
    note,
    createdAt: new Date().toISOString(),
  };
  await upsertDoc("session_exceptions", exc.id, exc);
  logger.info(`Extra session created for group ${groupId}`);
  res.status(201).json(exc);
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
  await upsertDoc("session_exceptions", id, updated);
  res.json(updated);
});

// PUT /sessions/:id/workout - write / replace the workout of ONE session (copy of the training)
router.put("/:id/workout", validate(sessionWorkoutSchema), async (req, res) => {
  const id = String(req.params.id);
  let groupId: string;
  let start: Date;
  let end: Date;
  const exc = await getDoc("session_exceptions", id);
  if (exc?.kind === "extra") {
    groupId = exc.groupId;
    start = new Date(exc.startTime);
    end = new Date(exc.endTime);
  } else {
    const occ = await resolveOccurrence(id);
    if (!occ) return res.status(404).json({ message: "Session not found", error: { code: "NOT_FOUND" } });
    groupId = occ.group.id;
    start = occ.start;
    end = occ.end;
  }

  const t = req.body.training;
  const assignmentId = `occ-${id}`;
  const existing = await getDoc("training_assignments", assignmentId);
  const now = new Date().toISOString();
  const assignment = {
    id: assignmentId,
    occurrenceId: id,
    trainingId: t.id,
    trainingSnapshot: {
      id: t.id,
      title: t.title ?? "",
      description: t.description ?? "",
      type: t.type,
      steps: t.steps ?? [],
      equipment: t.equipment ?? [],
      notes: t.notes ?? "",
      duration: t.duration,
      creationDate: t.creationDate ?? now,
    },
    groupId,
    athleteId: null,
    startTime: start.toISOString(),
    endTime: end.toISOString(),
    notes: "",
    status: "PENDING",
    createdAt: existing?.createdAt ?? now,
    updatedAt: now,
  };
  await upsertDoc("training_assignments", assignmentId, assignment);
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

// DELETE /sessions/:id/exception — undo a cancel/move, or delete an extra session
router.delete("/:id/exception", async (req, res) => {
  const id = String(req.params.id);
  const existing = await getDoc("session_exceptions", id);
  if (!existing) return res.status(404).json({ message: "Exception not found", error: { code: "NOT_FOUND" } });
  await deleteDoc("session_exceptions", id);
  res.json({ message: "Exception removed" });
});

export default router;
