/**
 * Demo seasons for the settings screen: two archived seasons with a snapshot, plus the active 2026/27 so the season
 * transition can be tried. Ids start with `demo-season-` so they can be removed again. Dry run by default.
 *
 *   npx ts-node --transpile-only scripts/seedDemoSeasons.ts            (dry run)
 *   npx ts-node --transpile-only scripts/seedDemoSeasons.ts --apply    (write)
 *   npx ts-node --transpile-only scripts/seedDemoSeasons.ts --remove   (delete the demo seasons again)
 */
import "dotenv/config";
import { listDocs, upsertDoc, deleteDoc } from "../src/db";
import { takeSnapshot } from "../src/services/seasonService";

const apply = process.argv.includes("--apply");
const remove = process.argv.includes("--remove");

(async () => {
  const existing = ((await listDocs("seasons")) as any[]).filter((s) => s.id.startsWith("demo-season-"));
  if (remove) {
    for (const s of existing) await deleteDoc("seasons", s.id);
    console.log(`removed ${existing.length} demo seasons`);
    process.exit(0);
  }

  const now = await takeSnapshot();
  const older = {
    takenAt: "2026-07-31T12:00:00.000Z",
    athletes: Math.max(1, now.athletes - 1),
    groups: now.groups.map((g) => ({ ...g, athletes: Math.max(1, g.athletes - 1) })),
  };
  const oldest = {
    takenAt: "2025-07-31T12:00:00.000Z",
    athletes: Math.max(1, now.athletes - 2),
    groups: now.groups.slice(0, Math.max(1, now.groups.length - 1)).map((g) => ({ ...g, athletes: Math.max(1, g.athletes - 2) })),
  };

  const seasons = [
    { id: "demo-season-2024", name: "2024/25", startDate: "2024-09-01", endDate: "2025-07-31", status: "archived", snapshot: oldest, createdAt: "2024-08-15T09:00:00.000Z" },
    { id: "demo-season-2025", name: "2025/26", startDate: "2025-09-01", endDate: "2026-07-31", status: "archived", snapshot: older, createdAt: "2025-08-15T09:00:00.000Z" },
    { id: "demo-season-2026", name: "2026/27", startDate: "2026-09-01", endDate: "2027-06-04", status: "active", createdAt: "2026-08-15T09:00:00.000Z" },
  ];
  const alreadyActive = ((await listDocs("seasons")) as any[]).find((s) => s.status === "active" && !s.id.startsWith("demo-season-"));
  console.log(`${apply ? "writing" : "would write"} ${seasons.length} demo seasons${alreadyActive ? " (a real active season exists: the demo 2026/27 is skipped)" : ""}`);
  if (apply) for (const s of seasons) if (!(s.status === "active" && alreadyActive)) await upsertDoc("seasons", s.id, s);
  process.exit(0);
})().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
