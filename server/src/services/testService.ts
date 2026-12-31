/**
 * Test protocols and the tests athletes do (wireframe design/wireframes/test-protocols.html).
 *
 * A protocol is built in the library like a block; placed in a session, its steps keep their `measure` marks and the
 * workout carries `test`. When the watch's activity of the session comes in (watch pull), the laps are read from
 * Intervals and the lap of each measured step is found: by position when the laps are the workout's steps, else the
 * one lap as long as the measured step. Nothing is guessed: with no clear lap the coach picks it (or types the result).
 * The result waits for the coach; saving writes it on the athlete, with the zones she approved, and those zones in
 * Intervals too (the watch's zone targets come from there).
 */
import { randomUUID } from "crypto";
import { deleteDoc, getDoc, listDocs, upsertDoc } from "../db";
import { intervals, type IntervalsSportSettings } from "../integrations/intervals/client";
import { INTERVALS_TYPE, lapPlan, type PlannedLap } from "../integrations/intervals/workoutText";
import { logger } from "../utils/logger";
import { findOccurrence, localIso, tenantTz, workoutOf } from "./watchService";
// the calculation is shared with the client; a relative path, since `@shared` is resolved only for types under ts-node-dev
import { paceUnitMeters, resultValue, segmentOfLaps, zonesOf } from "../../../shared/types/testProtocol";
import type {
  Athlete,
  DeviceActivity,
  SegmentData,
  SegmentPlan,
  SessionOccurrence,
  Test,
  TestLap,
  TestProtocol,
  TestResultDef,
  TestRun,
  TestSegment,
  TestSport,
  TrainingSnapshot,
  WatchLink,
  ZoneMeasure,
} from "@shared/types";

const SPORTS: TestSport[] = ["swim", "run", "bike"];
const METRICS = ["avgPower", "avgHr", "maxHr", "avgPace", "time", "distance", "twoSegPace"];
const MEASURES: ZoneMeasure[] = ["power", "hr", "pace"];

export const runId = (occId: string, athleteId: string) => `${occId}__${athleteId}`;

// ---------------------------------------------------------------- protocols

const num = (v: unknown) => (typeof v === "number" && isFinite(v) ? v : Number(v));

function cleanResult(r: any): TestResultDef | null {
  const name = String(r?.name ?? "").trim();
  if (!name || !METRICS.includes(r?.metric)) return null;
  const pcts = Array.isArray(r?.zones?.pcts) ? r.zones.pcts.map(num).filter((x: number) => x > 0 && x < 1000) : [];
  return {
    id: String(r.id || randomUUID()),
    name,
    metric: r.metric,
    segment: r.segment === "B" ? "B" : "A",
    factor: num(r.factor) > 0 ? num(r.factor) : 100,
    ...(MEASURES.includes(r?.zones?.measure) && pcts.length ? { zones: { measure: r.zones.measure, pcts } } : {}),
  };
}

export function cleanProtocol(body: any, id: string, prev?: TestProtocol): TestProtocol {
  const now = new Date().toISOString();
  return {
    id,
    name: String(body.name ?? "").trim() || "Test",
    sport: SPORTS.includes(body.sport) ? body.sport : "run",
    instructions: String(body.instructions ?? "").trim() || undefined,
    text: typeof body.text === "string" ? body.text : undefined,
    steps: Array.isArray(body.steps) ? body.steps : [],
    results: (Array.isArray(body.results) ? body.results : []).map(cleanResult).filter(Boolean) as TestResultDef[],
    folderId: typeof body.folderId === "string" && body.folderId ? body.folderId : undefined,
    ...(prev?.fromCatalog ? { fromCatalog: true } : {}),
    createdAt: prev?.createdAt ?? now,
    updatedAt: now,
  };
}

const CATALOG_MOVED = "tests-catalog-moved";

/** The old test catalog of the settings (a name and zones) becomes protocols once, to be completed in the library. */
async function moveCatalog(): Promise<void> {
  if (await getDoc("app_settings", CATALOG_MOVED)) return;
  const entries = ((await listDocs("test_catalog")) as any[]).filter((e) => e.status !== "archived");
  for (const e of entries) {
    const sport = SPORTS.includes(e.sport) ? (e.sport as TestSport) : undefined;
    if (!sport) continue;
    const id = `cat-${e.id}`;
    if (await getDoc("test_protocols", id)) continue;
    await upsertDoc("test_protocols", id, {
      ...cleanProtocol({ name: e.name, sport, instructions: e.zones ? `Zones: ${e.zones}` : undefined }, id),
      fromCatalog: true,
    });
  }
  await upsertDoc("app_settings", CATALOG_MOVED, { id: CATALOG_MOVED, at: new Date().toISOString(), moved: entries.length });
}

export async function listProtocols(): Promise<TestProtocol[]> {
  await moveCatalog();
  const all = (await listDocs("test_protocols")) as TestProtocol[];
  return all.sort((a, b) => a.sport.localeCompare(b.sport) || a.name.localeCompare(b.name));
}

export async function saveProtocol(id: string | undefined, body: any): Promise<TestProtocol | null> {
  const prev = id ? ((await getDoc("test_protocols", id)) as TestProtocol | null) : null;
  if (id && !prev) return null;
  const p = cleanProtocol(prev ? { ...prev, ...body } : body, id ?? randomUUID(), prev ?? undefined);
  await upsertDoc("test_protocols", p.id, p);
  return p;
}

export async function deleteProtocol(id: string): Promise<boolean> {
  if (!(await getDoc("test_protocols", id))) return false;
  await deleteDoc("test_protocols", id);
  return true;
}

// ---------------------------------------------------------------- finding the laps

/** the segments a protocol's results read */
export function segmentsOf(p: Pick<TestProtocol, "results">): TestSegment[] {
  const s = new Set<TestSegment>();
  for (const r of p.results) {
    s.add(r.segment);
    if (r.metric === "twoSegPace") {
      s.add("A");
      s.add("B");
    }
  }
  return [...s].sort();
}

function segmentPlans(plan: PlannedLap[]): Partial<Record<TestSegment, SegmentPlan>> {
  const out: Partial<Record<TestSegment, SegmentPlan>> = {};
  for (const seg of ["A", "B"] as TestSegment[]) {
    const laps = plan.filter((p) => p.measure === seg);
    if (!laps.length) continue;
    const sec = laps.reduce((a, l) => a + (l.sec ?? 0), 0);
    const meters = laps.reduce((a, l) => a + (l.meters ?? 0), 0);
    out[seg] = { laps: laps.length, ...(sec ? { sec } : {}), ...(meters ? { meters } : {}) };
  }
  return out;
}

/** a lap as long as a planned step: 10 % of a time (5 s at least), 5 % of a distance (10 m at least) */
function looksLike(lap: TestLap, p: PlannedLap): boolean {
  if (p.sec) return Math.abs(lap.sec - p.sec) <= Math.max(5, p.sec * 0.1);
  if (p.meters && lap.meters) return Math.abs(lap.meters - p.meters) <= Math.max(10, p.meters * 0.05);
  return false;
}

/** The laps of each measured segment, or null when it is not clear (the coach picks them). */
export function autoPick(plan: PlannedLap[], laps: TestLap[], segs: TestSegment[]): Partial<Record<TestSegment, number[]>> | null {
  if (!laps.length || !segs.length) return null;
  // 1. one lap per step of the workout: by position, when each measured lap is as long as its step
  if (laps.length === plan.length) {
    const picks: Partial<Record<TestSegment, number[]>> = {};
    let ok = true;
    for (const seg of segs) {
      const idx = plan.map((p, i) => (p.measure === seg ? i : -1)).filter((i) => i >= 0);
      if (!idx.length || !idx.every((i) => (!plan[i].sec && !plan[i].meters) || looksLike(laps[i], plan[i]))) ok = false;
      picks[seg] = idx.map((i) => laps[i].index);
    }
    if (ok) return picks;
  }
  // 2. a single measured step: the one lap as long as it
  const picks: Partial<Record<TestSegment, number[]>> = {};
  for (const seg of segs) {
    const steps = plan.filter((p) => p.measure === seg);
    if (steps.length !== 1) return null;
    const cands = laps.filter((l) => looksLike(l, steps[0]));
    if (cands.length !== 1) return null;
    picks[seg] = [cands[0].index];
  }
  return picks;
}

/** the data of each segment: the laps chosen (distance from the plan when the watch has none), or what was typed */
export function segmentData(
  run: Pick<TestRun, "laps" | "picks" | "manual">,
  plans: Partial<Record<TestSegment, SegmentPlan>>,
  manual: boolean
): Partial<Record<TestSegment, SegmentData>> {
  const out: Partial<Record<TestSegment, SegmentData>> = {};
  for (const seg of ["A", "B"] as TestSegment[]) {
    if (manual) {
      const m = run.manual?.[seg];
      if (m) out[seg] = { ...m, meters: m.meters ?? plans[seg]?.meters };
      continue;
    }
    const idx = run.picks?.[seg];
    if (!idx?.length) continue;
    const laps = (run.laps ?? []).filter((l) => idx.includes(l.index));
    if (!laps.length) continue;
    const d = segmentOfLaps(laps);
    out[seg] = { ...d, meters: d.meters ?? plans[seg]?.meters };
  }
  return out;
}

export function computeValues(p: TestProtocol, seg: Partial<Record<TestSegment, SegmentData>>) {
  const values: Record<string, number> = {};
  const summary: NonNullable<TestRun["summary"]> = [];
  for (const def of p.results) {
    const v = resultValue(def, p.sport, seg);
    if (v == null) continue;
    values[def.id] = v;
    summary.push({ name: def.name, metric: def.metric, value: v });
  }
  return { values, summary };
}

const lapOf = (x: any, i: number): TestLap => ({
  index: i,
  sec: Math.round(Number(x.moving_time || x.elapsed_time || 0)),
  ...(x.distance ? { meters: Math.round(Number(x.distance)) } : {}),
  ...(x.average_watts ? { avgPower: Math.round(Number(x.average_watts)) } : {}),
  ...(x.average_heartrate ? { avgHr: Math.round(Number(x.average_heartrate)) } : {}),
  ...(x.max_heartrate ? { maxHr: Math.round(Number(x.max_heartrate)) } : {}),
});

/** A test session's workout, the protocol it came from and the laps it plans; null when the session is not a test. */
async function testOf(o: SessionOccurrence): Promise<{ training: TrainingSnapshot; protocol: TestProtocol | null; plan: PlannedLap[] } | null> {
  const { training } = workoutOf(o);
  if (!training?.test?.protocolId) return null;
  const protocol = (await getDoc("test_protocols", training.test.protocolId)) as TestProtocol | null;
  return { training, protocol, plan: lapPlan(training) };
}

/** Reads the laps of the session's activity and finds the result (a run waiting for the coach). */
async function detectRun(o: SessionOccurrence, athleteId: string, activity: DeviceActivity, tz: string): Promise<TestRun | null> {
  const t = await testOf(o);
  if (!t?.protocol) return null;
  const laps = (await intervals.activityIntervals(activity.externalId)).map(lapOf);
  const segs = segmentsOf(t.protocol);
  const picks = autoPick(t.plan, laps, segs) ?? undefined;
  const base: TestRun = {
    id: runId(o.id, athleteId),
    occurrenceId: o.id,
    athleteId,
    protocolId: t.protocol.id,
    protocolName: t.training.test?.name || t.protocol.name,
    sport: t.protocol.sport,
    date: localIso(new Date(o.startTime), tz).slice(0, 10),
    status: "needsPick",
    source: "watch",
    activityId: activity.externalId,
    laps,
    picks,
    updatedAt: new Date().toISOString(),
  };
  if (picks) {
    const { values, summary } = computeValues(t.protocol, segmentData(base, segmentPlans(t.plan), false));
    if (Object.keys(values).length === t.protocol.results.length && summary.length) Object.assign(base, { values, summary, status: "pending" });
  }
  await upsertDoc("test_runs", base.id, base);
  return base;
}

/** After a watch pull: the test sessions that got their activity and have no result yet. */
export async function detectPulledTests(athleteId: string, occs: SessionOccurrence[]): Promise<number> {
  const docs = ((await listDocs("device_activities")) as DeviceActivity[]).filter((d) => d.athleteId === athleteId && d.occurrenceId && !d.ignored);
  if (!docs.length) return 0;
  const runs = new Set(((await listDocs("test_runs")) as TestRun[]).filter((r) => r.athleteId === athleteId).map((r) => r.occurrenceId));
  const tz = await tenantTz();
  let n = 0;
  for (const d of docs) {
    const o = occs.find((x) => x.id === d.occurrenceId);
    if (!o || runs.has(o.id) || !workoutOf(o).training?.test) continue;
    try {
      if (await detectRun(o, athleteId, d, tz)) n++;
    } catch (e) {
      logger.error(`Test laps for session ${o.id}: ${String(e)}`);
    }
  }
  return n;
}

// ---------------------------------------------------------------- the result window

export interface RunView {
  run: TestRun;
  protocol: TestProtocol | null;
  /** what the protocol expects of each segment */
  plans: Partial<Record<TestSegment, SegmentPlan>>;
  /** the workout's laps, in order (the lap table shows which step each lap is) */
  plan: PlannedLap[];
  athlete: Pick<Athlete, "id" | "name" | "zones" | "tests">;
  /** the athlete's watch is linked: approved zones go to Intervals too */
  linked: boolean;
}

/** The test of a session for one athlete: the saved run, or one read now (the watch's laps if any, else blank). */
export async function getRunView(occId: string, athleteId: string): Promise<RunView | null> {
  const o = await findOccurrence(occId, athleteId);
  const athlete = (await getDoc("athletes", athleteId)) as Athlete | null;
  if (!o || !athlete) return null;
  const t = await testOf(o);
  if (!t) return null;
  const tz = await tenantTz();
  let run = (await getDoc("test_runs", runId(occId, athleteId))) as TestRun | null;
  if (!run) {
    const act = ((await listDocs("device_activities")) as DeviceActivity[]).find((d) => d.athleteId === athleteId && d.occurrenceId === occId && !d.ignored);
    if (act && t.protocol) {
      try {
        run = await detectRun(o, athleteId, act, tz);
      } catch (e) {
        logger.error(`Test laps for session ${occId}: ${String(e)}`);
      }
    }
  }
  run ??= {
    id: runId(occId, athleteId),
    occurrenceId: occId,
    athleteId,
    protocolId: t.training.test!.protocolId,
    protocolName: t.training.test!.name || t.protocol?.name || "",
    sport: t.protocol?.sport ?? ((t.training.type === "gym" ? "run" : t.training.type) as TestSport),
    date: localIso(new Date(o.startTime), tz).slice(0, 10),
    status: "needsPick",
  };
  const link = (await getDoc("watch_links", athleteId)) as WatchLink | null;
  return {
    run,
    protocol: t.protocol,
    plans: segmentPlans(t.plan),
    plan: t.plan,
    athlete: { id: athlete.id, name: athlete.name, zones: athlete.zones, tests: athlete.tests },
    linked: !!link,
  };
}

/** The result again from other laps (`picks`) or typed data (`manual`); kept as waiting for the coach. */
export async function recomputeRun(occId: string, athleteId: string, body: { picks?: TestRun["picks"]; manual?: TestRun["manual"] }): Promise<RunView | null> {
  const view = await getRunView(occId, athleteId);
  if (!view?.protocol) return null;
  const manual = !!body.manual;
  const run: TestRun = {
    ...view.run,
    ...(manual ? { manual: body.manual, source: "manual" as const } : { picks: body.picks, source: "watch" as const }),
    updatedAt: new Date().toISOString(),
  };
  const { values, summary } = computeValues(view.protocol, segmentData(run, view.plans, manual));
  run.values = values;
  run.summary = summary;
  if (run.status !== "saved") run.status = summary.length ? "pending" : "needsPick";
  await upsertDoc("test_runs", run.id, run);
  return { ...view, run };
}

/** Writes the results on the athlete (one test entry each), the approved zones on the athlete and in Intervals. */
export async function saveRun(
  occId: string,
  athleteId: string,
  body: { values: Record<string, number>; picks?: TestRun["picks"]; manual?: TestRun["manual"]; zones?: ZoneMeasure[] }
): Promise<RunView | null> {
  const view = await getRunView(occId, athleteId);
  const p = view?.protocol;
  if (!view || !p) return null;
  const athlete = (await getDoc("athletes", athleteId)) as Athlete | null;
  if (!athlete) return null;

  const items = p.results.map((def) => ({ def, value: Number(body.values?.[def.id]) })).filter((x) => x.value > 0 && isFinite(x.value));
  const id = view.run.id;
  const tests: Test[] = (athlete.tests ?? []).filter((x) => x.runId !== id);
  for (const { def, value } of items) {
    tests.push({
      id: `${id}-${def.id}`,
      sport: p.sport,
      type: def.name,
      value,
      date: view.run.date,
      zones: zonesOf(def, value),
      metric: def.metric,
      protocolId: p.id,
      protocolName: view.run.protocolName,
      runId: id,
    });
  }
  const approve = new Set((body.zones ?? []).filter((m) => MEASURES.includes(m)));
  const withZones = items.filter((x) => x.def.zones && approve.has(x.def.zones.measure));
  const zones: Record<string, Record<string, number[]>> = JSON.parse(JSON.stringify(athlete.zones ?? {}));
  for (const { def, value } of withZones) {
    zones[p.sport] = { ...(zones[p.sport] ?? {}), [def.zones!.measure]: zonesOf(def, value)! };
  }
  await upsertDoc("athletes", athleteId, { ...athlete, tests, zones });

  let state: TestRun["intervals"] = undefined;
  if (withZones.length) {
    const link = (await getDoc("watch_links", athleteId)) as WatchLink | null;
    if (!link) state = "notLinked";
    else {
      try {
        await updateIntervalsZones(link.externalId, p.sport, withZones);
        state = "updated";
      } catch (e) {
        logger.error(`Intervals zones for athlete ${athleteId}: ${String(e)}`);
        state = "failed";
      }
    }
  }

  const summary = items.map(({ def, value }) => ({ name: def.name, metric: def.metric, value }));
  const run: TestRun = {
    ...view.run,
    ...(body.manual ? { manual: body.manual, source: "manual" as const } : body.picks ? { picks: body.picks, source: "watch" as const } : {}),
    values: Object.fromEntries(items.map(({ def, value }) => [def.id, value])),
    summary,
    status: "saved",
    zonesUpdated: [...new Set(withZones.map((x) => x.def.zones!.measure))],
    intervals: state,
    savedAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
  await upsertDoc("test_runs", run.id, run);
  const fresh = (await getDoc("athletes", athleteId)) as Athlete;
  return { ...view, run, athlete: { id: fresh.id, name: fresh.name, zones: fresh.zones, tests: fresh.tests } };
}

/** "Not now": the chip leaves the board; the window can still be opened from the session. */
export async function dismissRun(occId: string, athleteId: string): Promise<boolean> {
  const view = await getRunView(occId, athleteId);
  if (!view) return false;
  await upsertDoc("test_runs", view.run.id, { ...view.run, status: "dismissed", updatedAt: new Date().toISOString() });
  return true;
}

// ---------------------------------------------------------------- Intervals zones

/**
 * Our zones over Intervals' own: ours are its first zones; the zones it has above our top stay (Intervals keeps 7, the
 * last one open: 999 % or the max heart rate).
 */
function mergeZones(ours: number[], theirs: number[] | null | undefined, last: number): number[] {
  const top = ours[ours.length - 1];
  const above = (theirs ?? []).filter((x) => x > top);
  if (!above.length || above[above.length - 1] < last) above.push(Math.max(last, top + 1));
  return [...ours, ...above];
}

const namesFor = (zones: number[], names?: string[] | null) => zones.map((_, i) => names?.[i] ?? `Z${i + 1}`);

export async function updateIntervalsZones(externalId: string, sport: TestSport, items: { def: TestResultDef; value: number }[]): Promise<void> {
  const type = INTERVALS_TYPE[sport];
  const settings = (await intervals.sportSettings(externalId)).find((s) => s.types?.includes(type));
  if (!settings) throw new Error(`no ${type} settings in Intervals`);
  const body: Partial<IntervalsSportSettings> = {};
  for (const { def, value } of items) {
    const z = def.zones!;
    if (z.measure === "power") {
      body.ftp = Math.round(value);
      body.power_zones = mergeZones(z.pcts, settings.power_zones, 999);
      body.power_zone_names = namesFor(body.power_zones, settings.power_zone_names);
    } else if (z.measure === "hr") {
      const bpm = zonesOf(def, value)!;
      if (def.metric === "maxHr") body.max_hr = Math.round(value);
      else if (def.metric === "avgHr") body.lthr = Math.round(value);
      body.hr_zones = mergeZones(bpm, settings.hr_zones, body.max_hr ?? settings.max_hr ?? bpm[bpm.length - 1] + 1);
      body.hr_zone_names = namesFor(body.hr_zones, settings.hr_zone_names);
    } else if (z.measure === "pace") {
      body.threshold_pace = paceUnitMeters(sport) / value; // m/s
      body.pace_zones = mergeZones(z.pcts, settings.pace_zones, 999);
      body.pace_zone_names = namesFor(body.pace_zones, settings.pace_zone_names);
    }
  }
  await intervals.updateSportSettings(externalId, settings.id, body);
}
