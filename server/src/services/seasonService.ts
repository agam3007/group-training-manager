/**
 * Season transition (wireframe settings.html): close the active season with a snapshot of how it looked, open the
 * next one, and copy - only what the coach chose - into it. Groups, memberships and the fixed schedule continue
 * across seasons (they are not duplicated); what can be copied is the season plans (programs with their blocks,
 * weeks and scheduled workouts), shifted to the new season's dates. Races are NOT copied: they differ every year.
 */
import { listDocs, upsertDoc, query, getTenantId } from "../db";
import type { Season, SeasonSnapshot, Program, ProgramMesoBlock, PlannedWeek, ScheduledWorkout } from "@shared/types";

const DAY_MS = 86_400_000;
const parse = (s: string) => {
  const [y, m, d] = s.slice(0, 10).split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d));
};
const fmt = (d: Date) => d.toISOString().slice(0, 10);

/** How the organisation looks right now: groups with their members and weekly series. */
export async function takeSnapshot(): Promise<SeasonSnapshot> {
  const tenantId = await getTenantId();
  const [groups, rows] = await Promise.all([
    listDocs("groups") as Promise<any[]>,
    query<{ group_id: string; athlete_id: string }>(`SELECT group_id, athlete_id FROM athlete_groups WHERE tenant_id = $1 AND left_at IS NULL`, [tenantId]),
  ]);
  const members = new Map<string, Set<string>>();
  for (const r of rows) members.set(r.group_id, (members.get(r.group_id) ?? new Set()).add(r.athlete_id));
  const all = new Set(rows.map((r) => r.athlete_id));
  return {
    takenAt: new Date().toISOString(),
    athletes: all.size,
    groups: groups.map((g) => ({ id: g.id, name: g.name, athletes: members.get(g.id)?.size ?? 0, series: g.schedule?.length ?? 0 })),
  };
}

export interface TransitionInput {
  name: string;
  startDate: string;
  endDate: string;
  /** season plans to copy into the new season (empty = copy nothing) */
  programIds: string[];
}

export async function transition(input: TransitionInput): Promise<{ season: Season; copiedPrograms: number }> {
  const seasons = (await listDocs("seasons")) as Season[];
  const active = seasons.find((s) => s.status === "active");

  // close the current season with its snapshot
  if (active) await upsertDoc("seasons", active.id, { ...active, status: "archived", snapshot: await takeSnapshot() });

  const season: Season = {
    id: crypto.randomUUID(),
    name: input.name,
    startDate: input.startDate,
    endDate: input.endDate,
    status: "active",
    createdAt: new Date().toISOString(),
  };
  await upsertDoc("seasons", season.id, season);

  let copied = 0;
  if (input.programIds.length && active) {
    // whole weeks, so plan weeks keep starting on the same weekday
    const weeks = Math.round((parse(input.startDate).getTime() - parse(active.startDate).getTime()) / (7 * DAY_MS));
    const shift = (iso?: string) => (iso && /^\d{4}-\d{2}-\d{2}/.test(iso) ? fmt(new Date(parse(iso).getTime() + weeks * 7 * DAY_MS)) : iso);
    const [programs, blocks, plannedWeeks, workouts] = await Promise.all([
      listDocs("programs") as Promise<Program[]>,
      listDocs("meso_blocks") as Promise<ProgramMesoBlock[]>,
      listDocs("planned_weeks") as Promise<PlannedWeek[]>,
      listDocs("scheduled_workouts") as Promise<ScheduledWorkout[]>,
    ]);
    for (const p of programs.filter((x) => input.programIds.includes(x.id))) {
      const programId = crypto.randomUUID();
      await upsertDoc("programs", programId, {
        ...p,
        id: programId,
        name: `${p.name} — ${input.name}`,
        startDate: shift(p.startDate) ?? p.startDate,
        endDate: shift(p.endDate) ?? p.endDate,
        macroEvents: [], // races differ every year: the coach adds the new ones
        createdAt: new Date().toISOString(),
      });
      const blockIds = new Map<string, string>();
      for (const b of blocks.filter((x) => x.programId === p.id)) {
        const id = crypto.randomUUID();
        blockIds.set(b.id, id);
        await upsertDoc("meso_blocks", id, { ...b, id, programId });
      }
      const weekIds = new Map<string, string>();
      for (const w of plannedWeeks.filter((x) => blockIds.has(x.mesoBlockId))) {
        const id = crypto.randomUUID();
        weekIds.set(w.id, id);
        await upsertDoc("planned_weeks", id, { ...w, id, mesoBlockId: blockIds.get(w.mesoBlockId)! });
      }
      for (const w of workouts.filter((x) => x.programId === p.id)) {
        const id = crypto.randomUUID();
        await upsertDoc("scheduled_workouts", id, {
          ...w,
          id,
          programId,
          plannedWeekId: weekIds.get(w.plannedWeekId) ?? w.plannedWeekId,
          date: shift(w.date),
          status: "Planned",
          actualDuration: undefined,
          athleteNotes: undefined,
        });
      }
      copied++;
    }
  }
  return { season, copiedPrograms: copied };
}
