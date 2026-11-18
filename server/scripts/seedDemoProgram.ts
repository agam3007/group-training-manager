/**
 * Demo season plan for the group "מעוז": 6 weeks around today (Build → Peak → Taper) with Monday / Thursday
 * workouts from the library, applied to the group exactly like "Apply program" does. Everything has a `demo-`
 * id so it can be removed again. Dry run by default.
 *
 *   npx ts-node --transpile-only scripts/seedDemoProgram.ts            (dry run)
 *   npx ts-node --transpile-only scripts/seedDemoProgram.ts --apply    (write)
 *   npx ts-node --transpile-only scripts/seedDemoProgram.ts --remove   (delete the demo again)
 */
import "dotenv/config";
import { listDocs, upsertDoc, deleteDoc, query, getTenantId } from "../src/db";

const apply = process.argv.includes("--apply");
const remove = process.argv.includes("--remove");
const PROGRAM_ID = "demo-maoz";
const MARKER = `PROGRAM_APPLY:${PROGRAM_ID}`;
const START = new Date(2026, 10, 2); // Monday 2 Nov 2026 = week 1 (this week = week 3)

const BLOCKS = [
  { id: "demo-mb-build", name: "Build", start: 1, weeks: 3, pattern: "2:1", dist: { Z1_Z2: 70, Z3: 20, Z4_Z5: 10 } },
  { id: "demo-mb-peak", name: "Peak", start: 4, weeks: 2, pattern: "3:1", dist: { Z1_Z2: 60, Z3: 20, Z4_Z5: 20 } },
  { id: "demo-mb-taper", name: "Taper", start: 6, weeks: 1, pattern: "3:1", dist: { Z1_Z2: 75, Z3: 15, Z4_Z5: 10 } },
];
const VOLUME = [10, 12, 8, 14, 13, 7]; // hours per week (week 3 = deload under the 2:1 pattern)
const ZONES = [
  { Z1: 45, Z2: 25, Z3: 20, Z4: 8, Z5: 2 },
  { Z1: 40, Z2: 30, Z3: 20, Z4: 8, Z5: 2 },
  { Z1: 55, Z2: 30, Z3: 10, Z4: 5, Z5: 0 },
  { Z1: 35, Z2: 25, Z3: 20, Z4: 15, Z5: 5 },
  { Z1: 35, Z2: 25, Z3: 20, Z4: 15, Z5: 5 },
  { Z1: 50, Z2: 25, Z3: 15, Z4: 8, Z5: 2 },
];
// library workouts: swim zone 3 / swim volume / bike fartlek / bike steady / brick; "" = an empty placeholder to fill in
const WORKOUTS: [number, string][][] = [
  [[1, "1779107769745"], [4, "1779107577724"]],
  [[1, "1780575759005"], [4, "1778843010777"]],
  [[1, "1779107769745"], [4, "1794759679299"]],
  [[1, "1780575759005"], [4, "1779107577724"]],
  [[1, "1779107769745"], [4, ""]],
  [[1, ""], [4, ""]],
];

// what the empty slots should become (shown on the board as the week skeleton)
const EMPTY_SLOTS: Record<string, { sport: "swim" | "run" | "bike"; plannedMinutes: number; focus: string }> = {
  "5-4": { sport: "bike", plannedMinutes: 90, focus: "אינטרוולים Z4" },
  "6-1": { sport: "swim", plannedMinutes: 60, focus: "טכניקה + קצב תחרות" },
  "6-4": { sport: "run", plannedMinutes: 40, focus: "ריצה קלה לפני התחרות" },
};

(async () => {
  const tenantId = await getTenantId();
  const groups: any[] = await listDocs("groups");
  const group = groups.find((g) => g.name === "מעוז");
  if (!group) throw new Error('group "מעוז" not found');

  if (remove) {
    const managed = ((await listDocs("training_assignments")) as any[]).filter((a) => (a.notes ?? "").includes(MARKER));
    for (const a of managed) await deleteDoc("training_assignments", a.id);
    await deleteDoc("programs", PROGRAM_ID).catch(() => undefined); // blocks / weeks / workouts cascade
    console.log(`removed demo program and ${managed.length} applied assignments`);
    process.exit(0);
  }

  const trainings: any[] = await listDocs("trainings");
  const members = await query<{ athlete_id: string }>(
    `SELECT athlete_id FROM athlete_groups WHERE tenant_id = $1 AND group_id = $2 AND left_at IS NULL`,
    [tenantId, group.id]
  );
  const end = new Date(START);
  end.setDate(end.getDate() + 6 * 7 - 1);
  const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

  const docs: { table: string; id: string; doc: any }[] = [];
  docs.push({
    table: "programs",
    id: PROGRAM_ID,
    doc: {
      id: PROGRAM_ID, name: "דמו — מעוז 6 שבועות", assigneeType: "Group", assigneeName: "מעוז", assigneeId: group.id,
      sport: "Triathlon", startDate: iso(START), endDate: iso(end), durationType: "dates", mainGoal: "הדגמה: Build → Peak → Taper",
      level: "Intermediate", createdAt: new Date().toISOString(), macroEvents: [],
    },
  });
  const weekIdByNumber = new Map<number, string>();
  BLOCKS.forEach((b, order) => {
    docs.push({
      table: "meso_blocks", id: b.id,
      doc: { id: b.id, programId: PROGRAM_ID, name: b.name, order, startWeekNumber: b.start, durationWeeks: b.weeks, loadingPattern: b.pattern, intensityDistribution: b.dist },
    });
    for (let w = b.start; w < b.start + b.weeks; w++) {
      const id = `demo-pw-${w}`;
      weekIdByNumber.set(w, id);
      docs.push({
        table: "planned_weeks", id,
        doc: { id, mesoBlockId: b.id, weekNumber: w, targetVolumeHours: VOLUME[w - 1], targetDistribution: ZONES[w - 1], focus: w === 3 ? "Deload" : "General" },
      });
    }
  });

  const scheduled: { id: string; week: number; day: number; libId: string }[] = [];
  WORKOUTS.forEach((days, i) => days.forEach(([day, libId]) => scheduled.push({ id: `demo-sw-${i + 1}-${day}`, week: i + 1, day, libId })));
  for (const s of scheduled) {
    const hint = s.libId ? {} : EMPTY_SLOTS[`${s.week}-${s.day}`] ?? {};
    docs.push({
      table: "scheduled_workouts", id: s.id,
      doc: { id: s.id, programId: PROGRAM_ID, plannedWeekId: weekIdByNumber.get(s.week), workoutLibraryId: s.libId, ...hint, weekNumber: s.week, dayOfWeek: s.day, status: "Planned" },
    });
    // "Apply program": one assignment per athlete of the group, on the program's weekday at the group's usual time
    const date = new Date(START);
    date.setDate(date.getDate() + (s.week - 1) * 7 + (s.day - 1));
    date.setHours(17, 30, 0, 0);
    const t = trainings.find((x) => x.id === s.libId);
    for (const m of members) {
      const id = `demo-as-${s.id}-${m.athlete_id}`;
      docs.push({
        table: "training_assignments", id,
        doc: {
          id, trainingId: s.libId || s.id,
          trainingSnapshot: t ? { id: t.id, title: t.title, description: t.description, type: t.type, steps: t.steps, notes: t.notes, duration: t.duration, creationDate: t.creationDate } : undefined,
          athleteId: m.athlete_id, groupId: group.id, startTime: date.toISOString(), status: "PENDING",
          createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), notes: `${MARKER} | Applied from program דמו — מעוז 6 שבועות`,
        },
      });
    }
  }

  console.log(`${apply ? "writing" : "would write"}: 1 program, ${BLOCKS.length} blocks, ${weekIdByNumber.size} planned weeks, ${scheduled.length} scheduled workouts, ${docs.filter((d) => d.table === "training_assignments").length} applied assignments (${members.length} athletes)`);
  if (apply) for (const d of docs) await upsertDoc(d.table, d.id, d.doc);
  process.exit(0);
})().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
