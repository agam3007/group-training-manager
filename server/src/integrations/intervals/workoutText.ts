/**
 * A workout of the board → the workout text Intervals.icu parses into steps (and passes on to the watch).
 *
 * Intervals' syntax (forum "Workout builder"): a step is a line starting with "-"; a line before a group of steps
 * holding "4x" repeats them; other lines are headers. Durations: 30s, 10m, 1m30 ("m" = minutes); distances: km, mi,
 * mtr (meters). Targets: "Z2" (power zone), "Z2 HR", "75%" (of FTP), "75% HR", "80% Pace". Text before the duration
 * is the step's cue on the watch.
 */
import type { TrainingSnapshot, TrainingType, WorkoutStep, ZoneTarget } from "@shared/types";

export type ZoneTargets = Partial<Record<TrainingType, ZoneTarget>>;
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

/** the cue shown on the watch: stroke, drill, the intensity when it is not a target, the coach's note */
function cueOf(step: WorkoutStep, target: string | undefined): string {
  const parts = [step.strokeLabel ?? step.stroke, step.movement, target ? undefined : step.intensity, step.tags?.join(" "), clean(step.notes), step.inserts && `+ ${clean(step.inserts)}`];
  // a cue must not start with something Intervals reads as a duration / target
  return parts.filter(Boolean).join(" ").replace(/^[\d-]/, (c) => `· ${c}`);
}

function stepLine(step: WorkoutStep, sport: TrainingType, targets: ZoneTargets): string | undefined {
  let amount: string | undefined;
  if (step.mode === "time" && step.duration) amount = durationText(step.duration, step.unit);
  else if (step.mode === "distance" && step.distance) amount = distanceText(step.distance, step.unit);
  else if (step.mode === "distance" && step.duration) amount = durationText(step.duration, step.unit);
  const target = targetText(step.intensity, sport, targets);
  const cue = cueOf(step, target);
  if (!amount && !cue) return undefined;
  if (!amount) return `- ${cue}`; // a step with no length: lap button on the watch
  return `- ${[cue, amount, target].filter(Boolean).join(" ")}`;
}

function restLine(sec: number): string {
  return `- Rest ${durationText(sec, "s")}`;
}

/** one gym exercise as a text line (strength workouts are not passed on as structured steps) */
function exerciseText(step: WorkoutStep): string {
  const reps = step.mode === "time" && step.duration ? durationText(step.duration, step.unit) : `${step.reps ?? ""}${step.repsMax ? `-${step.repsMax}` : ""}`;
  const load = step.load ? ` @ ${step.load.value ?? ""}${step.load.unit === "kg" ? "kg" : step.load.unit === "pct1rm" ? "% 1RM" : step.load.unit === "bw" ? " BW" : ` ${step.load.unit.toUpperCase()}`}` : "";
  return `${step.sets ?? 1} x ${reps} ${step.exercise?.name ?? ""}${load}${step.rest ? ` (rest ${durationText(step.rest, "s")})` : ""}`.replace(/\s+/g, " ").trim();
}

/** The Intervals workout text of a workout. `sport` = the session's sport when the workout has none of its own. */
export function workoutText(training: TrainingSnapshot, targets: ZoneTargets = DEFAULT_TARGETS): string {
  const sport = training.type;
  const out: string[] = [];
  let lastPart: string | undefined;

  const steps = training.steps ?? [];
  for (const step of steps) {
    const stepSport = step.sport ?? sport;

    // a new part of the workout → a header line (a blank line before it ends the previous repeat group)
    const partKey = step.part?.id ?? step.part?.kind;
    if (step.part && partKey !== lastPart) {
      const header = step.part.name?.trim() || KIND_HEADER[step.part.kind] || "";
      if (header) out.push("", clean(header));
      lastPart = partKey;
    }

    if (step.exercise) {
      out.push(exerciseText(step));
      continue;
    }
    if (step.mode === "text") {
      const t = clean(step.notes);
      if (t) out.push("", t.replace(/\d+\s*x\b/gi, (m) => m.replace("x", "×"))); // a heading must not read as a repeat
      continue;
    }
    if (step.mode === "rest") {
      const sec = step.duration ? (step.unit === "min" ? step.duration * 60 : step.duration) : step.rest;
      out.push(sec ? restLine(sec) : "- Rest");
      continue;
    }

    const line = stepLine(step, stepSport, targets);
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

  const body = out.join("\n").replace(/\n{3,}/g, "\n\n").trim();
  const notes = clean(training.notes);
  return notes ? `${body}\n\n${notes}` : body;
}
