/**
 * Demo coach feedback for the library screen: ratings on past sessions that used a library workout, so the cards show
 * averages and the "successful" tag. The documents carry `demo: true` so they can be removed again. Dry run by default.
 *
 *   npx ts-node --transpile-only scripts/seedDemoFeedback.ts            (dry run)
 *   npx ts-node --transpile-only scripts/seedDemoFeedback.ts --apply    (write)
 *   npx ts-node --transpile-only scripts/seedDemoFeedback.ts --remove   (delete the demo feedback again)
 */
import "dotenv/config";
import { listDocs, upsertDoc, deleteDoc } from "../src/db";

const apply = process.argv.includes("--apply");
const remove = process.argv.includes("--remove");

// ratings given to the 1st, 2nd, 3rd ... most used workout (one rating per past session, in time order)
const PLAN: { ratings: number[]; tags: string[][]; notes: (string | undefined)[] }[] = [
  { ratings: [5, 5, 4, 5], tags: [["flow", "engagement"], ["flow"], ["difficulty"], ["flow", "engagement"]], notes: ["עבד מעולה — זרימה טובה ומעורבות גבוהה", undefined, "מעט קל מדי לחלק מהקבוצה", "הקבוצה אהבה"] },
  { ratings: [4, 5, 5], tags: [["engagement"], ["flow", "engagement"], ["flow"]], notes: [undefined, "עבד מצוין לפני התחרות", undefined] },
  { ratings: [3, 4], tags: [["difficulty"], ["difficulty", "flow"]], notes: ["ארוך מדי — קיצרנו את שלב הסיום", undefined] },
];

(async () => {
  const docs = ((await listDocs("app_settings")) as any[]).filter((s) => typeof s.id === "string" && s.id.startsWith("wfb-") && s.demo);
  if (remove) {
    for (const d of docs) await deleteDoc("app_settings", d.id);
    console.log(`removed ${docs.length} demo feedback documents`);
    process.exit(0);
  }

  const now = Date.now();
  const past = ((await listDocs("training_assignments")) as any[])
    .filter((a) => a.occurrenceId && a.trainingId && a.startTime && new Date(a.startTime).getTime() <= now)
    .sort((a, b) => String(a.startTime).localeCompare(String(b.startTime)));
  const byTraining = new Map<string, any[]>();
  for (const a of past) byTraining.set(a.trainingId, [...(byTraining.get(a.trainingId) ?? []), a]);
  const ranked = [...byTraining.entries()].sort((a, b) => b[1].length - a[1].length);

  const out: any[] = [];
  PLAN.forEach((plan, i) => {
    const entry = ranked[i];
    if (!entry) return;
    entry[1].slice(-plan.ratings.length).forEach((a, k) => {
      out.push({
        id: `wfb-${a.occurrenceId}`,
        occurrenceId: a.occurrenceId,
        trainingId: a.trainingId,
        rating: plan.ratings[k],
        tags: plan.tags[k],
        note: plan.notes[k],
        at: new Date(new Date(a.startTime).getTime() + 3_600_000).toISOString(),
        demo: true,
      });
    });
  });
  console.log(`${apply ? "writing" : "would write"} ${out.length} demo feedback documents for ${new Set(out.map((o) => o.trainingId)).size} workouts`);
  if (apply) for (const d of out) await upsertDoc("app_settings", d.id, d);
  process.exit(0);
})().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
