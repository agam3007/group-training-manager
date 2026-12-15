import { getDoc, listDocs, upsertDoc } from "../db";
import { resolveOccurrence } from "./occurrenceService";

/**
 * A saved block was renamed: its copies in sessions that have not ended yet take the new name (a part keeps the id of
 * the block it was copied from in `step.part.blockId`). Past sessions keep the name they had, and a part the coach
 * renamed inside a session no longer carries the block id, so it is not touched.
 */

/** Same rule as the client's autoTitle: the names of the core parts (not warm-up / cool-down). Null when a part to name has no name. */
function autoTitle(steps: any[]): string | null {
  const parts: { id: string; name: string; kind: string }[] = [];
  for (const s of steps) {
    const p = s.part;
    if (!p) return null; // an editor-written section: its label is translated on the client
    if (parts[parts.length - 1]?.id !== p.id) parts.push({ id: p.id, name: p.name ?? "", kind: p.kind });
  }
  const core = parts.filter((p) => p.kind !== "warmup" && p.kind !== "cooldown");
  const named = core.length ? core : parts;
  if (!named.length || named.some((p) => !p.name)) return null;
  const title = [...new Set(named.map((p) => p.name))].join(" + ");
  return title.length > 60 ? `${title.slice(0, 58)}…` : title;
}

/** Renames the block's parts in one workout (and its automatic title). True when something changed. */
export function renameInTraining(training: any, blockId: string, name: string): boolean {
  const steps: any[] = training?.steps ?? [];
  if (!steps.some((s) => s.part?.blockId === blockId && s.part.name !== name)) return false;
  const before = autoTitle(steps);
  training.steps = steps.map((s) => (s.part?.blockId === blockId ? { ...s, part: { ...s.part, name } } : s));
  // a title the coach typed stays; an empty or automatic one follows the parts
  if (!training.title || (before !== null && training.title === before)) {
    const after = autoTitle(training.steps);
    if (after !== null) training.title = after;
  }
  return true;
}

/** When the session ends (ms): a moved or one-time session by its exception, else its workout's slot, else the schedule. */
async function sessionEnd(id: string, assignment?: any): Promise<number | null> {
  const exc = await getDoc("session_exceptions", id);
  if (exc?.endTime) return Date.parse(exc.endTime);
  const a = assignment ?? (await getDoc("training_assignments", `occ-${id}`));
  if (a?.endTime) return Date.parse(a.endTime);
  const occ = await resolveOccurrence(id);
  return occ ? occ.end.getTime() : null;
}

/** Returns how many sessions changed. */
export async function renameBlockInUpcomingSessions(blockId: string, name: string): Promise<number> {
  const now = Date.now();
  let changed = 0;

  // the session's workout (and the levels that do the base workout)
  for (const a of await listDocs("training_assignments")) {
    if (!a.occurrenceId || !a.trainingSnapshot) continue;
    if (!a.trainingSnapshot.steps?.some((s: any) => s.part?.blockId === blockId)) continue;
    const end = await sessionEnd(a.occurrenceId, a);
    if (end === null || end <= now) continue;
    if (renameInTraining(a.trainingSnapshot, blockId, name)) {
      await upsertDoc("training_assignments", a.id, { ...a, updatedAt: new Date().toISOString() });
      changed++;
    }
  }

  // levels with their own workout
  for (const sp of await listDocs("session_splits")) {
    const uses = (sp.variants ?? []).some((v: any) => v.training?.steps?.some((s: any) => s.part?.blockId === blockId));
    if (!uses) continue;
    const end = await sessionEnd(sp.id);
    if (end === null || end <= now) continue;
    let any = false;
    for (const v of sp.variants) if (v.training && renameInTraining(v.training, blockId, name)) any = true;
    if (any) {
      await upsertDoc("session_splits", sp.id, { ...sp, updatedAt: new Date().toISOString() });
      changed++;
    }
  }
  return changed;
}
