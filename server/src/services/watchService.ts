/**
 * The athlete's watch, through Intervals.icu (wireframe design/wireframes/board-watch-sync.html):
 *  - push: the sessions of a linked athlete from now on (PUSH_DAYS ahead) are kept on their Intervals calendar, which
 *    passes them on to the watch. A changed / moved session is updated, a cancelled / deleted / emptied one removed.
 *    With autoSend off only sessions already sent are kept up to date; new ones are sent by hand.
 *  - pull: the activities the watch recorded are matched to the athlete's sessions (the planned workout Intervals paired
 *    them with, else the same day and sport) and shown on them; the rest are "done, not planned" (grey on the board).
 * After every change made on the board (a non-GET request) the tenant's linked athletes are pushed again, a few
 * seconds later (scheduleWatchPush).
 */
import crypto from "crypto";
import { deleteDoc, getDoc, getTenantId, listDocs, query, upsertDoc } from "../db";
import { tenantContext } from "../db/tenantContext";
import { getOccurrences } from "./occurrenceService";
import { feedbackId, writeFeedback } from "./athletePortalService";
import { intervals, intervalsConfigured, IntervalsError, type IntervalsActivity, type IntervalsEvent } from "../integrations/intervals/client";
import { INTERVALS_TYPE, workoutText } from "../integrations/intervals/workoutText";
import { logger } from "../utils/logger";
import type { Athlete, DeviceActivity, SessionException, SessionOccurrence, TrainingSnapshot, TrainingType, WatchEvent, WatchLink, WatchStatus, WatchSyncResult, ZoneTarget } from "@shared/types";

const HOUR = 3600000;
const DAY = 24 * HOUR;
/** sessions this many days ahead are kept on the watch (Intervals passes on the next 7 to Garmin) */
const PUSH_DAYS = 14;
/** activities of the last days pulled on each sync */
const PULL_DAYS = 14;
/** a session that started up to this long ago is still updated on the watch (one with no hour: until its day ends) */
const PUSH_GRACE = 6 * HOUR;

const SPORT_NAME: Record<TrainingType, string> = { run: "ריצה", bike: "רכיבה", swim: "שחייה", gym: "כוח" };

// ---------- the link ----------

export async function getWatchStatus(athleteId: string): Promise<WatchStatus> {
  const link = (await getDoc("watch_links", athleteId)) as WatchLink | null;
  return { configured: intervalsConfigured(), link: link ?? undefined };
}

export async function linkAthlete(athleteId: string, body: { externalId: string; targets?: WatchLink["targets"]; cues?: WatchLink["cues"]; autoSend?: boolean }): Promise<WatchLink> {
  // the account must be reachable with the coach's key (her own, or an athlete who follows her as coach)
  const account = await intervals.athlete(body.externalId.trim());
  const existing = (await getDoc("watch_links", athleteId)) as WatchLink | null;
  const link: WatchLink = {
    id: athleteId,
    athleteId,
    provider: "intervals",
    externalId: String(account.id ?? body.externalId.trim()),
    targets: body.targets ?? existing?.targets,
    cues: body.cues ?? existing?.cues,
    autoSend: body.autoSend ?? existing?.autoSend ?? true,
    linkedAt: existing?.linkedAt ?? new Date().toISOString(),
    pulledAt: existing?.pulledAt,
  };
  await upsertDoc("watch_links", athleteId, link);
  return link;
}

export async function updateLink(athleteId: string, patch: { targets?: WatchLink["targets"]; cues?: WatchLink["cues"]; autoSend?: boolean }): Promise<WatchLink | null> {
  const link = (await getDoc("watch_links", athleteId)) as WatchLink | null;
  if (!link) return null;
  const next: WatchLink = { ...link, targets: patch.targets ?? link.targets, cues: patch.cues ?? link.cues, autoSend: patch.autoSend ?? link.autoSend };
  await upsertDoc("watch_links", athleteId, next);
  return next;
}

/** Unlink: the coming sessions are taken off the watch; what the watch recorded stays. */
export async function unlinkAthlete(athleteId: string): Promise<void> {
  const link = (await getDoc("watch_links", athleteId)) as WatchLink | null;
  if (!link) return;
  const from = Date.now() - PUSH_GRACE;
  for (const rec of await eventsOf(athleteId)) {
    if (new Date(rec.start).getTime() >= from) await removeEvent(link, rec).catch((e) => logger.error(`watch: unlink remove ${rec.id}: ${e.message}`));
    else await deleteDoc("watch_events", rec.id);
  }
  await deleteDoc("watch_links", athleteId);
}

// ---------- time ----------

const tzCache = new Map<string, string>();
export async function tenantTz(): Promise<string> {
  const id = await getTenantId();
  if (!tzCache.has(id)) {
    const rows = await query<{ timezone: string | null }>(`SELECT timezone FROM tenants WHERE id = $1`, [id]).catch(() => []);
    tzCache.set(id, rows[0]?.timezone || "Asia/Jerusalem");
  }
  return tzCache.get(id)!;
}

/** "2026-12-30T07:00:00" in the tenant's time zone */
export function localIso(at: Date, tz: string): string {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" })
      .formatToParts(at)
      .map((x) => [x.type, x.value])
  );
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}:${p.second}`;
}

// ---------- push ----------

/** the workout the athlete does in a session: their own, their level's, or the session's */
export function workoutOf(o: SessionOccurrence): { training?: TrainingSnapshot; scale?: number } {
  if (o.myPlan?.mode === "replaced" && o.myPlan.training) return { training: o.myPlan.training };
  if (o.myPlan?.mode === "adapted") return { training: o.plannedTraining, scale: o.myPlan.scale };
  if (o.myVariant?.training) return { training: o.myVariant.training };
  return { training: o.plannedTraining, scale: o.myVariant?.mode === "scaled" ? o.myVariant.scale : undefined };
}

function sportOf(o: SessionOccurrence, training?: TrainingSnapshot): TrainingType | undefined {
  return training?.type ?? (o.sports?.[0] as TrainingType | undefined) ?? (o.sport as TrainingType | undefined);
}

/** the planned workout a session puts on the watch, or null (cancelled, nothing written) */
function eventOf(o: SessionOccurrence, link: WatchLink, tz: string, zones?: Athlete["zones"]): IntervalsEvent | null {
  if (o.status === "cancelled" || o.postponedOut) return null;
  const { training, scale } = workoutOf(o);
  if (!training?.steps?.length) return null;
  const sport = sportOf(o, training);
  const base = training.title?.trim() || o.title?.trim() || (o.personal ? "" : o.groupName) || (sport ? SPORT_NAME[sport] : "אימון");
  const name = scale && scale !== 100 ? `${base} (${scale}%)` : base;
  const start = new Date(o.startTime);
  const startLocal = o.timeOfDay === "day" ? `${localIso(start, tz).slice(0, 10)}T00:00:00` : localIso(start, tz);
  return {
    category: "WORKOUT",
    start_date_local: startLocal,
    type: sport ? INTERVALS_TYPE[sport] : "Workout",
    name,
    description: workoutText(
      training,
      link.targets as Partial<Record<TrainingType, ZoneTarget>> | undefined,
      { cues: link.cues, zones },
      Math.round((new Date(o.endTime).getTime() - start.getTime()) / 60000) || undefined
    ),
    external_id: `gtm-${o.id}`,
  };
}

const hashOf = (ev: IntervalsEvent) => crypto.createHash("sha1").update(JSON.stringify(ev)).digest("hex");
const recordId = (occId: string, athleteId: string) => `${occId}__${athleteId}`;

async function eventsOf(athleteId: string): Promise<WatchEvent[]> {
  return ((await listDocs("watch_events")) as WatchEvent[]).filter((r) => r.athleteId === athleteId);
}

async function removeEvent(link: WatchLink, rec: WatchEvent): Promise<void> {
  try {
    await intervals.deleteEvent(link.externalId, rec.eventId);
  } catch (e) {
    // already deleted in Intervals: fine
    if (!(e instanceof IntervalsError && e.status === 404)) throw e;
  }
  await deleteDoc("watch_events", rec.id);
}

/** put one session's workout on the watch (create or update); false when there is nothing to send */
async function putEvent(link: WatchLink, o: SessionOccurrence, ev: IntervalsEvent, rec: WatchEvent | undefined): Promise<boolean> {
  const hash = hashOf(ev);
  if (rec && rec.hash === hash) return false;
  let eventId: number | undefined;
  if (rec) {
    try {
      eventId = (await intervals.updateEvent(link.externalId, rec.eventId, ev)).id ?? rec.eventId;
    } catch (e) {
      if (!(e instanceof IntervalsError && e.status === 404)) throw e; // deleted in Intervals: send it again
    }
  }
  if (eventId === undefined) eventId = (await intervals.createEvent(link.externalId, ev)).id;
  if (eventId === undefined) throw new Error("Intervals returned no event id");
  const next: WatchEvent = { id: recordId(o.id, link.athleteId), occurrenceId: o.id, athleteId: link.athleteId, provider: "intervals", eventId, hash, start: o.startTime, sentAt: new Date().toISOString() };
  await upsertDoc("watch_events", next.id, next);
  return true;
}

/**
 * Bring the athlete's watch in line with their sessions from now on. `create`: also send sessions not sent yet
 * (autoSend); else only the ones already there are updated or removed.
 */
async function pushAthlete(link: WatchLink, create: boolean, result: WatchSyncResult): Promise<void> {
  const tz = await tenantTz();
  const now = new Date();
  const from = new Date(now.getTime() - PUSH_GRACE);
  const today = localIso(now, tz).slice(0, 10);
  // a session with no exact hour (start = a nominal time, 00:00 for "some time in the day") stays on the watch all its day
  const over = (o: SessionOccurrence) => (o.timeOfDay ? localIso(new Date(o.startTime), tz).slice(0, 10) < today : new Date(o.startTime) < from);
  const to = new Date(now.getTime() + PUSH_DAYS * DAY);
  const [occs, recs, athlete] = await Promise.all([getOccurrences(new Date(now.getTime() - DAY), to, { athleteId: link.athleteId }), eventsOf(link.athleteId), getDoc("athletes", link.athleteId) as Promise<Athlete | null>]);
  const recByOcc = new Map(recs.map((r) => [r.occurrenceId, r]));
  const seen = new Set<string>();

  for (const o of occs) {
    seen.add(o.id); // a session that is over keeps its planned workout in Intervals (it pairs with the activity)
    if (over(o)) continue;
    const rec = recByOcc.get(o.id);
    const ev = eventOf(o, link, tz, athlete?.zones);
    try {
      if (ev && (rec || create)) {
        if (await putEvent(link, o, ev, rec)) result.sent++;
      } else if (!ev && rec) {
        await removeEvent(link, rec);
        result.removed++;
      }
    } catch (e: any) {
      result.errors = [...(result.errors ?? []), `${o.id}: ${e.message}`];
    }
  }
  // sent sessions that are gone (deleted, or moved out of the range)
  for (const rec of recs) {
    const t = new Date(rec.start).getTime();
    if (seen.has(rec.occurrenceId) || t < now.getTime() - DAY || t >= to.getTime()) continue;
    try {
      await removeEvent(link, rec);
      result.removed++;
    } catch (e: any) {
      result.errors = [...(result.errors ?? []), `${rec.occurrenceId}: ${e.message}`];
    }
  }
}

/** Send one session to the watch by hand (autoSend off), or take it off. */
export async function sendSession(occId: string, athleteId: string): Promise<"sent" | "empty" | "unlinked" | "not_found"> {
  const link = (await getDoc("watch_links", athleteId)) as WatchLink | null;
  if (!link) return "unlinked";
  const o = await findOccurrence(occId, athleteId);
  if (!o) return "not_found";
  const athlete = (await getDoc("athletes", athleteId)) as Athlete | null;
  const ev = eventOf(o, link, await tenantTz(), athlete?.zones);
  if (!ev) return "empty";
  const rec = (await getDoc("watch_events", recordId(occId, athleteId))) as WatchEvent | null;
  await putEvent(link, o, ev, rec ?? undefined);
  return "sent";
}

export async function unsendSession(occId: string, athleteId: string): Promise<void> {
  const link = (await getDoc("watch_links", athleteId)) as WatchLink | null;
  const rec = (await getDoc("watch_events", recordId(occId, athleteId))) as WatchEvent | null;
  if (!rec) return;
  if (link) await removeEvent(link, rec);
  else await deleteDoc("watch_events", rec.id);
}

/** the athlete's view of one session (looked up around its date) */
export async function findOccurrence(occId: string, athleteId: string): Promise<SessionOccurrence | undefined> {
  const exc = (await getDoc("session_exceptions", occId)) as SessionException | null;
  const m = /-(\d{4})(\d{2})(\d{2})-\d+$/.exec(occId);
  const around = exc?.startTime ? new Date(exc.startTime) : m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : null;
  if (!around) return undefined;
  const list = await getOccurrences(new Date(around.getTime() - 20 * DAY), new Date(around.getTime() + 20 * DAY), { athleteId });
  return list.find((o) => o.id === occId);
}

// ---------- pull ----------

const RUN = new Set(["Run", "VirtualRun", "TrailRun"]);
const BIKE = new Set(["Ride", "VirtualRide", "GravelRide", "MountainBikeRide", "EBikeRide", "EMountainBikeRide", "Velomobile", "Handcycle"]);
const SWIM = new Set(["Swim", "OpenWaterSwim"]);
const GYM = new Set(["WeightTraining", "Workout", "Crossfit", "HighIntensityIntervalTraining", "Pilates", "Yoga"]);
function sportOfType(type?: string): TrainingType | undefined {
  if (!type) return undefined;
  if (RUN.has(type)) return "run";
  if (BIKE.has(type)) return "bike";
  if (SWIM.has(type)) return "swim";
  if (GYM.has(type)) return "gym";
  return undefined;
}

/** the sports a session holds (its workout, its steps, its slot) */
function sportsOfSession(o: SessionOccurrence): Set<string> {
  const { training } = workoutOf(o);
  const s = new Set<string>();
  if (training?.type) s.add(training.type);
  for (const st of training?.steps ?? []) if (st.sport) s.add(st.sport);
  for (const x of o.sports ?? []) s.add(x);
  if (o.sport) s.add(o.sport);
  return s;
}

const num = (v: unknown) => (typeof v === "number" && isFinite(v) && v > 0 ? v : undefined);

async function pullAthlete(link: WatchLink, result: WatchSyncResult): Promise<void> {
  const tz = await tenantTz();
  const now = new Date();
  const fromD = new Date(now.getTime() - PULL_DAYS * DAY);
  const acts = await intervals.activities(link.externalId, localIso(fromD, tz).slice(0, 10), localIso(now, tz).slice(0, 10));
  if (!acts.length) return;

  const [occs, recs, prevDocs] = await Promise.all([
    getOccurrences(new Date(fromD.getTime() - DAY), new Date(now.getTime() + DAY), { athleteId: link.athleteId }),
    eventsOf(link.athleteId),
    listDocs("device_activities") as Promise<DeviceActivity[]>,
  ]);
  const prevById = new Map(prevDocs.filter((d) => d.athleteId === link.athleteId).map((d) => [d.id, d]));
  const occById = new Map(occs.map((o) => [o.id, o]));
  const occByEvent = new Map(recs.map((r) => [r.eventId, r.occurrenceId]));
  // a session takes one activity
  const taken = new Set([...prevById.values()].map((d) => d.occurrenceId).filter(Boolean) as string[]);

  for (const a of acts as IntervalsActivity[]) {
    if (!a?.id || !a.start_date_local) continue;
    const id = `intervals-${link.athleteId}-${a.id}`;
    const prev = prevById.get(id);
    const doc: DeviceActivity = {
      id,
      provider: "intervals",
      externalId: String(a.id),
      athleteId: link.athleteId,
      sport: sportOfType(a.type),
      type: a.type,
      name: a.name,
      startLocal: a.start_date_local,
      start: a.start_date,
      movingTime: num(a.moving_time),
      elapsedTime: num(a.elapsed_time),
      distance: num(a.distance),
      avgHr: num(a.average_heartrate),
      maxHr: num(a.max_heartrate),
      load: num(a.icu_training_load),
      occurrenceId: prev?.occurrenceId,
      ignored: prev?.ignored,
      pulledAt: now.toISOString(),
    };
    if (!prev) result.pulled++;

    if (!doc.occurrenceId && !doc.ignored) {
      const match = matchSession(a, doc, occs, occById, occByEvent, taken, tz);
      if (match) {
        doc.occurrenceId = match.id;
        taken.add(match.id);
        result.matched++;
        await markDone(match.id, link.athleteId);
      } else if (!prev) result.unplanned++;
    }
    await upsertDoc("device_activities", id, doc);
  }

  // test sessions that got their activity: the laps give the result (waits for the coach)
  try {
    const { detectPulledTests } = await import("./testService");
    await detectPulledTests(link.athleteId, occs);
  } catch (e) {
    logger.error(`Test results for athlete ${link.athleteId}: ${String(e)}`);
  }
}

function matchSession(
  a: IntervalsActivity,
  doc: DeviceActivity,
  occs: SessionOccurrence[],
  occById: Map<string, SessionOccurrence>,
  occByEvent: Map<number, string>,
  taken: Set<string>,
  tz: string
): SessionOccurrence | undefined {
  // 1. the planned workout Intervals paired the activity with (one we sent)
  if (a.paired_event_id) {
    const occId = occByEvent.get(a.paired_event_id);
    const o = occId ? occById.get(occId) : undefined;
    if (o && !taken.has(o.id)) return o;
  }
  // 2. the same day and sport; the closest in time
  const day = doc.startLocal.slice(0, 10);
  const at = doc.start ? new Date(doc.start).getTime() : undefined;
  const cands = occs.filter((o) => {
    if (taken.has(o.id) || o.status === "cancelled" || o.postponedOut) return false;
    if (localIso(new Date(o.startTime), tz).slice(0, 10) !== day) return false;
    const sports = sportsOfSession(o);
    return !!doc.sport && (sports.has(doc.sport) || sports.size === 0);
  });
  if (!cands.length) return undefined;
  // a session the athlete's own sport is written in wins over one with no sport at all
  const score = (o: SessionOccurrence) => (sportsOfSession(o).size ? 0 : 1e12) + (at && !o.timeOfDay ? Math.abs(new Date(o.startTime).getTime() - at) : 0);
  return cands.sort((x, y) => score(x) - score(y))[0];
}

/** a session the watch recorded is "done", unless a status was already given */
async function markDone(occId: string, athleteId: string): Promise<void> {
  const existing: any = await getDoc("app_settings", feedbackId(occId, athleteId));
  const fb = existing?.feedback;
  if (fb?.status) return;
  await writeFeedback(athleteId, occId, { status: "done", rpe: fb?.rpe, note: fb?.note, performed: fb?.performed });
}

// ---------- the activities the board shows ----------

/** activities done but not planned (no session), between two dates */
export async function unplannedActivities(athleteId: string, from: Date, to: Date): Promise<DeviceActivity[]> {
  const tz = await tenantTz();
  const lo = localIso(from, tz);
  const hi = localIso(to, tz);
  return ((await listDocs("device_activities")) as DeviceActivity[])
    .filter((d) => d.athleteId === athleteId && !d.occurrenceId && !d.ignored && d.startLocal >= lo && d.startLocal < hi)
    .sort((x, y) => x.startLocal.localeCompare(y.startLocal));
}

/** an unplanned activity → a personal session of the athlete, done (with the watch's numbers) */
export async function adoptActivity(id: string): Promise<SessionException | null> {
  const d = (await getDoc("device_activities", id)) as DeviceActivity | null;
  if (!d || d.occurrenceId) return null;
  const start = d.start ? new Date(d.start) : new Date(d.startLocal);
  const secs = d.elapsedTime ?? d.movingTime ?? 3600;
  const exc: SessionException = {
    id: `extra-${crypto.randomUUID()}`,
    kind: "extra",
    athleteId: d.athleteId,
    startTime: start.toISOString(),
    endTime: new Date(start.getTime() + Math.max(secs, 60) * 1000).toISOString(),
    title: d.name,
    sports: d.sport ? [d.sport] : undefined,
    createdAt: new Date().toISOString(),
  };
  await upsertDoc("session_exceptions", exc.id, exc);
  await upsertDoc("device_activities", d.id, { ...d, occurrenceId: exc.id });
  await markDone(exc.id, d.athleteId);
  return exc;
}

export async function ignoreActivity(id: string): Promise<boolean> {
  const d = (await getDoc("device_activities", id)) as DeviceActivity | null;
  if (!d) return false;
  await upsertDoc("device_activities", d.id, { ...d, ignored: true });
  return true;
}

// ---------- sync ----------

/** push the coming sessions and pull the last activities of one athlete */
export async function syncAthlete(athleteId: string): Promise<WatchSyncResult | null> {
  const link = (await getDoc("watch_links", athleteId)) as WatchLink | null;
  if (!link) return null;
  const result: WatchSyncResult = { sent: 0, removed: 0, pulled: 0, matched: 0, unplanned: 0, at: new Date().toISOString() };
  await pushAthlete(link, link.autoSend, result).catch((e) => (result.errors = [...(result.errors ?? []), `push: ${e.message}`]));
  await pullAthlete(link, result).catch((e) => (result.errors = [...(result.errors ?? []), `pull: ${e.message}`]));
  await upsertDoc("watch_links", athleteId, { ...link, pulledAt: result.at });
  if (result.errors?.length) logger.error(`watch sync ${athleteId}: ${result.errors.join(" | ")}`);
  return result;
}

const timers = new Map<string, NodeJS.Timeout>();
const running = new Set<string>();

/** After a change on the board: push the tenant's linked athletes again in a few seconds (changes in a row: once). */
export function scheduleWatchPush(tenantId: string, delayMs = 4000): void {
  if (!intervalsConfigured()) return;
  clearTimeout(timers.get(tenantId));
  timers.set(
    tenantId,
    setTimeout(() => {
      timers.delete(tenantId);
      if (running.has(tenantId)) return scheduleWatchPush(tenantId, delayMs);
      running.add(tenantId);
      tenantContext
        .run({ tenantId }, async () => {
          const links = (await listDocs("watch_links")) as WatchLink[];
          for (const link of links) {
            const result: WatchSyncResult = { sent: 0, removed: 0, pulled: 0, matched: 0, unplanned: 0, at: new Date().toISOString() };
            await pushAthlete(link, link.autoSend, result);
            if (result.sent || result.removed) logger.info(`watch push ${link.athleteId}: ${result.sent} sent, ${result.removed} removed`);
            if (result.errors?.length) logger.error(`watch push ${link.athleteId}: ${result.errors.join(" | ")}`);
          }
        })
        .catch((e) => logger.error(`watch push failed: ${e.message ?? e}`))
        .finally(() => running.delete(tenantId));
    }, delayMs)
  );
}
