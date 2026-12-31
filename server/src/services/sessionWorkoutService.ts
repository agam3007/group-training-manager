/**
 * Writing the workout of one session (a training_assignments row linked by `occurrenceId`), shared by the
 * single-session route and by week copy / templates.
 */
import { getDoc, upsertDoc } from "../db";

export async function saveOccurrenceWorkout(opts: {
  occurrenceId: string;
  groupId: string | null;
  athleteId?: string | null;
  start: Date;
  end: Date;
  training: any;
}) {
  const { occurrenceId: id, groupId, start, end, training: t } = opts;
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
      goal: t.goal ?? "",
      skills: t.skills ?? "",
      emphasis: t.emphasis ?? "",
      successCriteria: t.successCriteria ?? "",
      levels: t.levels ?? [],
      audience: t.audience ?? "",
      ownPlan: t.ownPlan,
      ...(t.test?.protocolId ? { test: { protocolId: String(t.test.protocolId), name: String(t.test.name ?? "") } } : {}),
      duration: t.duration,
      creationDate: t.creationDate ?? now,
    },
    groupId,
    athleteId: opts.athleteId ?? null,
    startTime: start.toISOString(),
    endTime: end.toISOString(),
    notes: "",
    status: "PENDING",
    createdAt: existing?.createdAt ?? now,
    updatedAt: now,
  };
  await upsertDoc("training_assignments", assignmentId, assignment);
  return assignment;
}
