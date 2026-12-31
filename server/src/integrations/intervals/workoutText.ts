/**
 * A workout of the board → the workout text Intervals.icu parses into steps (and passes on to the watch).
 *
 * Intervals' syntax (forum "Workout builder"): a step is a line starting with "-"; a line before a group of steps
 * holding "4x" repeats them; other lines are headers. Durations: 30s, 10m, 1m30 ("m" = minutes); distances: km, mi,
 * mtr (meters). Targets: "Z2" (power zone), "Z2 HR", "75%" (of FTP), "75% HR", "80% Pace". Text before the duration
 * is the step's cue on the watch.
 *
 * Text Intervals would read as part of the step (tested against its parser 2026-12-30): "Z2" and "75%" become a power
 * target, "140w" watts, "1km" a distance, "95 rpm" cadence, "4:30" a duration, and a hyphen between numbers swallows
 * the range. Free text (cues, headers, notes) is therefore written safe: "זון 2", "75 אחוז", "140 וואט", "1 ק״מ",
 * "4׳30", "5׳35–6׳10" (geresh, en dash).
 */
import type { Athlete, TrainingSnapshot, TrainingType, WorkoutStep, ZoneTarget } from "@shared/types";

export type ZoneTargets = Partial<Record<TrainingType, ZoneTarget>>;

/**
 * What else a zone shows on the watch besides its target: `cues` = per sport, the measure written as text in the step
 * ("קצב 5׳35–6׳10" next to a heart-rate target), from the athlete's own zones (`zones`, as on the athlete card).
 */
export interface ZoneExtras {
  cues?: ZoneTargets;
  zones?: Athlete["zones"];
}

const UNIT_HE: Record<string, string> = { km: "ק״מ", mtr: "מ׳", mi: "מייל", m: "דק׳", s: "שנ׳", h: "ש׳", w: "וואט", rpm: "סל״ד", bpm: "פעימות" };

/** free text that Intervals keeps as text (see the header) */
export function safeText(s: string): string {
  return s
    .replace(/(\d):(\d\d)/g, "$1׳$2")
    .replace(/(\d)\s*-\s*(\d)/g, "$1–$2")
    .replace(/\b[ZV]([1-5])\b/gi, "זון $1")
    .replace(/(\d+(?:\.\d+)?)\s*%/g, "$1 אחוז")
    .replace(/(\d)\s*(km|mtr|mi|m|s|h|w|rpm|bpm)\b/gi, (_, d: string, u: string) => `${d} ${UNIT_HE[u.toLowerCase()]}`)
    .replace(/(\d+)\s*x(?=\s|\d|$)/gi, "$1×");
}

/** seconds as "4׳30" (a pace or a rest, never read as a duration) */
function clockText(sec: number): string {
  const total = Math.round(sec);
  return `${Math.floor(total / 60)}׳${String(total % 60).padStart(2, "0")}`;
}

const CUE_WORD: Record<ZoneTarget, string> = { HR: "דופק", PACE: "קצב", POWER: "וואט" };

/** "קצב 5׳35–6׳10" / "דופק 142–158" for zone `n` (1-5) of a sport, from the athlete's zones; undefined when not filled */
function zoneCue(n: number, sport: TrainingType, by: ZoneTarget, zones?: Athlete["zones"]): string | undefined {
  const sz = (zones as Record<string, { hr?: number[]; pace?: number[]; power?: number[] }> | undefined)?.[sport];
  const arr = by === "HR" ? sz?.hr : by === "PACE" ? sz?.pace : sz?.power;
  if (!arr?.length || n > arr.length) return undefined;
  const fmt = (v: number) => (by === "PACE" ? clockText(v) : String(Math.round(v)));
  // the first zone is open at its easy end (as on the athlete card): pace "4׳50+", heart rate / watts "עד 142"
  const range = n === 1 ? (by === "PACE" ? `${fmt(arr[0])}+` : `עד ${fmt(arr[0])}`) : `${fmt(arr[n - 2])}–${fmt(arr[n - 1])}`;
  return `${CUE_WORD[by]} ${range}`;
}
export const DEFAULT_TARGETS: ZoneTargets = { run: "HR", bike: "HR", swim: "PACE" };

export const INTERVALS_TYPE: Record<TrainingType, string> = { run: "Run", bike: "Ride", swim: "Swim", gym: "WeightTraining" };

const KIND_HEADER: Record<string, string> = { warmup: "Warmup", technique: "Technique", main: "Main set", cooldown: "Cooldown", other: "" };

/** "10m", "45s", "1m30", "90m" */
function durationText(value: number, unit?: string): string {
  const sec = unit === "s" || unit === "sec" ? value : unit === "h" ? value * 3600 : value * 60;
  const total = Math.round(sec);
  if (total < 60) return `${total}s`;
  const m = Math.floor(total / 60);
  const s = total % 60;
  return s ? `${m}m${String(s).padStart(2, "0")}` : `${m}m`;
}

function distanceText(value: number, unit?: string): string {
  if (unit === "km") return `${value}km`;
  if (unit === "mi") return `${value}mi`;
  return `${value}mtr`;
}

/** the target Intervals understands, or undefined (the intensity then goes into the cue as written) */
function targetText(intensity: string | undefined, sport: TrainingType, targets: ZoneTargets): string | undefined {
  const i = intensity?.toUpperCase().trim();
  if (!i) return undefined;
  const zone = /^[ZV]([1-5])$/.exec(i);
  if (zone) {
    if (sport === "swim") return undefined; // no zone targets in the pool on most watches
    const by = targets[sport] ?? DEFAULT_TARGETS[sport];
    return by === "POWER" ? `Z${zone[1]}` : by === "PACE" ? `Z${zone[1]} Pace` : `Z${zone[1]} HR`;
  }
  const pct = /^(\d{2,3})%\s*(FTP)?$/.exec(i);
  if (pct) {
    if (pct[2] || (sport === "bike" && (targets.bike ?? DEFAULT_TARGETS.bike) === "POWER")) return `${pct[1]}%`;
    return undefined; // a bare % on a run or a swim: of what is not known, keep it as text
  }
  return undefined;
}

const clean = (s?: string) => (s ?? "").replace(/\s*\n\s*/g, " · ").replace(/\s+/g, " ").trim();

/** the cue shown on the watch: the zone's second measure, stroke, drill, the intensity when it is not a target, the note */
function cueOf(step: WorkoutStep, target: string | undefined, extra?: string): string {
  const parts = [extra, step.strokeLabel ?? step.stroke, step.movement, target ? undefined : step.intensity, step.tags?.join(" "), clean(step.notes), step.inserts && `+ ${clean(step.inserts)}`];
  // a cue must not start with something Intervals reads as a duration / target
  return safeText(parts.filter(Boolean).join(" ")).replace(/^[\d-]/, (c) => `· ${c}`);
}

function stepLine(step: WorkoutStep, sport: TrainingType, targets: ZoneTargets, extras?: ZoneExtras): string | undefined {
  let amount: string | undefined;
  if (step.mode === "time" && step.duration) amount = durationText(step.duration, step.unit);
  else if (step.mode === "distance" && step.distance) amount = distanceText(step.distance, step.unit);
  else if (step.mode === "distance" && step.duration) amount = durationText(step.duration, step.unit);
  const target = targetText(step.intensity, sport, targets);
  const zone = /^[ZV]([1-5])$/i.exec(step.intensity?.trim() ?? "");
  const cueBy = extras?.cues?.[sport];
  const extra = target && zone && cueBy ? zoneCue(Number(zone[1]), sport, cueBy, extras?.zones) : undefined;
  const cue = cueOf(step, target, extra);
  if (!amount && !cue) return undefined;
  if (!amount) return `- ${cue}`; // a step with no length: lap button on the watch
  return `- ${[cue, amount, target].filter(Boolean).join(" ")}`;
}

function restLine(sec: number): string {
  return `- מנוחה ${durationText(sec, "s")}`;
}

/** one gym exercise as a text line (strength workouts are not passed on as structured steps) */
function exerciseText(step: WorkoutStep): string {
  const min = step.unit === "s" || step.unit === "sec" ? (step.duration ?? 0) / 60 : (step.duration ?? 0);
  const reps = step.mode === "time" && step.duration ? clockText(min * 60) : `${step.reps ?? ""}${step.repsMax ? `–${step.repsMax}` : ""}`;
  const load = step.load ? ` @ ${step.load.value ?? ""}${step.load.unit === "kg" ? " ק״ג" : step.load.unit === "pct1rm" ? " אחוז 1RM" : step.load.unit === "bw" ? " משקל גוף" : ` ${step.load.unit.toUpperCase()}`}` : "";
  const name = safeText(step.exercise?.name ?? "");
  return `${step.sets ?? 1}×${reps} ${name}${load}${step.rest ? ` (מנוחה ${clockText(step.rest)})` : ""}`.replace(/\s+/g, " ").trim();
}

/** The Intervals workout text of a workout. `sport` = the session's sport when the workout has none of its own. */
export function workoutText(training: TrainingSnapshot, targets: ZoneTargets = DEFAULT_TARGETS, extras?: ZoneExtras, fallbackMinutes?: number): string {
  const sport = training.type;
  const out: string[] = [];
  let lastPart: string | undefined;
  let lastHeader = "";

  const steps = training.steps ?? [];
  for (const step of steps) {
    const stepSport = step.sport ?? sport;

    // a new part of the workout → a header line (a blank line before it ends the previous repeat group)
    const partKey = step.part?.id ?? step.part?.kind;
    if (step.part && partKey !== lastPart) {
      const header = step.part.name?.trim() || KIND_HEADER[step.part.kind] || "";
      lastHeader = header ? safeText(clean(header)) : "";
      if (lastHeader) out.push("", lastHeader);
      lastPart = partKey;
    }

    if (step.exercise) {
      out.push(exerciseText(step));
      continue;
    }
    if (step.mode === "text") {
      // a counted line ("3 שעות נפח", "5 ג'אמפ סקוואט") keeps its number
      const count = (step.reps ?? 1) > 1 ? `${step.reps}${step.repsMax ? `–${step.repsMax}` : ""} ` : "";
      const t = clean(`${count}${step.notes ?? ""}`);
      // a heading must not read as a repeat or a step; the first line of a written part is already its header
      if (t && safeText(t) !== lastHeader) out.push("", safeText(t));
      continue;
    }
    if (step.mode === "rest") {
      const sec = step.duration ? (step.unit === "min" ? step.duration * 60 : step.duration) : step.rest;
      out.push(sec ? restLine(sec) : "- מנוחה");
      continue;
    }

    const line = stepLine(step, stepSport, targets, extras);
    if (!line) continue;
    // nested repeats (5 * 4 * ...) are flattened: Intervals has one level of repeats
    const times = (step.sets ?? 1) * (step.reps ?? 1);
    if (times > 1) {
      out.push("", `${times}x`, line);
      if (step.rest) out.push(restLine(step.rest));
      out.push("");
    } else {
      out.push(line);
      if (step.rest) out.push(restLine(step.rest));
    }
  }

  // a workout written only as text: one step of its length, so the watch still has something to follow
  if (sport !== "gym" && !out.some((l) => l.startsWith("- "))) {
    const minutes = training.duration || fallbackMinutes;
    if (minutes) out.push("", `- ${durationText(minutes, "min")}`);
  }

  const body = out.join("\n").replace(/\n{3,}/g, "\n\n").trim();
  const notes = safeText(clean(training.notes));
  return notes ? `${body}\n\n${notes}` : body;
}

/** One lap the watch will record for a workout: each step line of the workout text (repeats counted out) is a lap. */
export interface PlannedLap {
  /** a test's measured step */
  measure?: "A" | "B";
  sec?: number;
  meters?: number;
  rest?: boolean;
}

function stepSeconds(value: number, unit?: string): number {
  return unit === "s" || unit === "sec" ? value : unit === "h" ? value * 3600 : value * 60;
}

/**
 * The laps of a workout in the order the watch records them, built the same way as `workoutText` writes its step lines
 * (a test's result is read from the lap of its measured step).
 */
export function lapPlan(training: TrainingSnapshot): PlannedLap[] {
  const sport = training.type;
  const out: PlannedLap[] = [];
  const restLap = (sec?: number): PlannedLap => ({ rest: true, sec });
  for (const step of training.steps ?? []) {
    if (step.exercise || step.mode === "text") continue;
    if (step.mode === "rest") {
      out.push(restLap(step.duration ? (step.unit === "min" ? step.duration * 60 : step.duration) : step.rest));
      continue;
    }
    if (!stepLine(step, step.sport ?? sport, DEFAULT_TARGETS)) continue;
    const lap: PlannedLap = { ...(step.measure ? { measure: step.measure } : {}) };
    if (step.mode === "time" && step.duration) lap.sec = stepSeconds(step.duration, step.unit);
    else if (step.mode === "distance" && step.distance) lap.meters = step.unit === "km" ? step.distance * 1000 : step.unit === "mi" ? step.distance * 1609.34 : step.distance;
    else if (step.mode === "distance" && step.duration) lap.sec = stepSeconds(step.duration, step.unit);
    const times = (step.sets ?? 1) * (step.reps ?? 1);
    for (let i = 0; i < times; i++) {
      out.push({ ...lap });
      if (step.rest) out.push(restLap(step.rest));
    }
  }
  if (sport !== "gym" && !out.length) {
    const minutes = training.duration;
    if (minutes) out.push({ sec: minutes * 60 });
  }
  return out;
}
