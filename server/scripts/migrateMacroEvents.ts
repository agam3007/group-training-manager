/**
 * One-off, idempotent: copy the macro events of season plans (programs.macroEvents) into goal_events.
 * Dry run by default; pass --apply to write. Existing rows (id `macro-<eventId>`) are left alone, and the
 * programs are not modified. (Apply only after the server has started once: it creates the table.) Events without an ISO date or without a resolvable group / athlete are skipped.
 *
 *   npx ts-node --transpile-only scripts/migrateMacroEvents.ts [--apply]
 */
import "dotenv/config";
import { listDocs, getDoc, upsertDoc } from "../src/db";

const apply = process.argv.includes("--apply");
const SPORT: Record<string, string> = { Triathlon: "triathlon", Running: "run", Swimming: "swim", Cycling: "bike" };

(async () => {
  const [programs, groups, athletes] = await Promise.all([listDocs("programs"), listDocs("groups"), listDocs("athletes")]);
  let made = 0;
  let skipped = 0;
  for (const p of programs as any[]) {
    const owner =
      p.assigneeType === "Group"
        ? { ownerType: "group", doc: (groups as any[]).find((g) => g.name === p.assigneeName) }
        : { ownerType: "athlete", doc: (athletes as any[]).find((a) => a.name === p.assigneeName) };
    for (const e of p.macroEvents ?? []) {
      const id = `macro-${e.id}`;
      const iso = /^\d{4}-\d{2}-\d{2}$/;
      if (!owner.doc || !iso.test(e.date ?? "")) {
        console.log(`skip   ${e.name} (${e.date}) — ${!owner.doc ? "owner not found" : "no calendar date"}`);
        skipped++;
        continue;
      }
      // before the first server start the table does not exist yet: nothing can exist in it
      const already = await getDoc("goal_events", id).catch(() => null);
      if (already) {
        console.log(`exists ${e.name}`);
        continue;
      }
      const kind = e.type === "Test" ? "test" : e.type === "Training Camp" ? "camp" : "race";
      const goal = {
        id,
        kind,
        priority: kind === "race" ? e.type[0] : undefined,
        title: e.name,
        date: e.date,
        endDate: e.endDate && iso.test(e.endDate) && e.endDate !== e.date ? e.endDate : undefined,
        sport: SPORT[p.sport],
        location: e.location || undefined,
        notes: e.notes || undefined,
        ownerType: owner.ownerType,
        ownerId: owner.doc.id,
        programId: p.id,
        createdAt: new Date().toISOString(),
      };
      console.log(`${apply ? "write " : "would "} ${kind}${goal.priority ?? ""} ${e.name} ${e.date} -> ${owner.ownerType} ${owner.doc.name}`);
      if (apply) await upsertDoc("goal_events", id, goal);
      made++;
    }
  }
  console.log(`${apply ? "written" : "would write"}: ${made}, skipped: ${skipped}`);
  process.exit(0);
})().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
