/**
 * A session's workout as a list of parts (warm-up block, technique block, a part written by hand...), for building a
 * workout on the board without the full editor. Parts live on the steps (`step.part`); a workout written in the editor
 * has no parts, so it is split by its section headers (WU / MAIN / CD...) instead.
 */
import type { BlockKind, ScaleBy, StepPart, Training, TrainingSnapshot, TrainingType, WorkoutBlock, WorkoutStep } from "@/shared/types";
import { applyKind, blockPreviewText, copyBlockSteps, kindFromSteps, kindOfSet } from "@/components/calendar/components/trainingPopup/components/blockTools/BlockTools";
import { parseWorkoutText } from "@/components/calendar/components/trainingPopup/utils";
import { exerciseMinutes, looksLikeExerciseText, parseExerciseText } from "@/exercises/strengthText";
import { getCatalog } from "@/exercises/catalog";

export interface WorkoutPart {
  id: string;
  /** "" = an unnamed section of an editor-written workout: shown by its kind */
  name: string;
  kind: BlockKind;
  source?: StepPart["source"];
  /** the saved block it came from (its name follows the block until the coach renames it here) */
  blockId?: string;
  /** % of the original amounts; unset = 100 */
  scale?: number;
  scaleBy?: ScaleBy;
  /** estimated minutes of its block (at 100 %) */
  minutes?: number;
  steps: WorkoutStep[];
}

/** Consecutive steps of the same part (or, with no part, of the same section) form one part. */
export function toParts(steps: WorkoutStep[] = []): WorkoutPart[] {
  const out: (WorkoutPart & { key: string })[] = [];
  for (const s of steps) {
    const key = s.part ? `p:${s.part.id}` : `s:${s.setType ?? ""}`;
    const last = out[out.length - 1];
    if (last && last.key === key) last.steps.push(s);
    else
      out.push({
        key,
        id: s.part?.id ?? `sec-${s.id}`,
        name: s.part?.name ?? "",
        kind: s.part?.kind ?? kindOfSet(s.setType),
        source: s.part?.source,
        blockId: s.part?.blockId,
        scale: s.part?.scale,
        scaleBy: s.part?.scaleBy,
        minutes: s.part?.minutes,
        steps: [s],
      });
  }
  return out.map((p) => {
    const rest: Partial<typeof p> = { ...p };
    delete rest.key;
    return rest as WorkoutPart;
  });
}

/** Back to steps, each one carrying its part. */
export const fromParts = (parts: WorkoutPart[]): WorkoutStep[] =>
  parts.flatMap((p) =>
    p.steps.map((st) => ({
      ...st,
      part: { id: p.id, name: p.name, kind: p.kind, ...(p.source ? { source: p.source } : {}), ...(p.blockId ? { blockId: p.blockId } : {}), ...(p.scale && p.scale !== 100 ? { scale: p.scale, ...(p.scaleBy === "reps" ? { scaleBy: p.scaleBy } : {}) } : {}), ...(p.minutes ? { minutes: p.minutes } : {}) },
    }))
  );

/** Where a new part goes: a warm-up after the warm-ups at the top, a cool-down at the end, anything else before the cool-down. */
export function insertPart(parts: WorkoutPart[], part: WorkoutPart): WorkoutPart[] {
  let i = parts.length;
  if (part.kind === "warmup") {
    i = 0;
    while (i < parts.length && parts[i].kind === "warmup") i++;
  } else if (part.kind !== "cooldown") {
    const c = parts.findIndex((p) => p.kind === "cooldown");
    if (c >= 0) i = c;
  }
  return [...parts.slice(0, i), part, ...parts.slice(i)];
}

/** A copy of a saved block as a part (changing it never touches the block). */
export const partFromBlock = (b: WorkoutBlock): WorkoutPart => ({
  id: crypto.randomUUID(),
  name: b.name,
  kind: b.kind,
  source: "block",
  blockId: b.id,
  ...(b.duration ? { minutes: b.duration } : {}),
  steps: applyKind(copyBlockSteps(b.steps), b.kind),
});

/** A line that is a title, not a set ("פירמידה מהירה", not "4*100 Z3"): the parser reads it as a lone text step. */
function isTitle(line: string): boolean {
  const steps = parseWorkoutText(line, "swim").blocks as WorkoutStep[];
  return steps.length === 1 && steps[0].mode === "text";
}

/** The part's title line, when its first step is a title the coach wrote (it becomes the name, not a step). */
function titleOf(steps: WorkoutStep[]): string {
  const first = steps[0];
  return first?.mode === "text" && first.notes?.trim() && steps.length > 1 ? first.notes.replace(/^#+\s*/, "").trim() : "";
}

const MAIN_HEADER = /^\s*(main|main set|set|עיקרי|סט עיקרי|חלק עיקרי)\b/i;

/** The first line that is not a bare header, without a leading header word: the name of a written part. */
function nameFromText(text: string): string {
  const lines = text.split("\n").map((l) => l.trim()).filter(Boolean);
  const line = lines.find((l) => !/:\s*$/.test(l)) ?? lines[0] ?? "";
  const name = line.replace(/^[^\d:]{1,20}:\s*/, "").trim();
  return name.length > 40 ? `${name.slice(0, 38)}…` : name;
}

/**
 * Text written in the session window -> steps. The parser files a line with no header under the main set, so when an
 * existing part is re-written without a header it keeps its kind (a warm-up stays a warm-up).
 */
export function stepsFromText(text: string, sport: TrainingType, keepKind?: BlockKind): { steps: WorkoutStep[]; kind: BlockKind; title: string } {
  // gym exercise lines ("A. 3 x 10 Pushups · BW"), maybe under a title line: back into exercise rows
  if (sport === "gym") {
    const [first, ...rest] = text.trim().split("\n");
    const body = looksLikeExerciseText(text) ? text : rest.length && looksLikeExerciseText(rest.join("\n")) ? rest.join("\n") : null;
    if (body != null) {
      const ex = parseExerciseText(body, getCatalog());
      const kind = keepKind ?? kindFromSteps(ex);
      return { steps: applyKind(ex, kind), kind, title: body === text ? "" : first.replace(/^[^\d:]{1,20}:\s*/, "").trim() || first.trim() };
    }
  }
  const all = parseWorkoutText(text, sport).blocks as WorkoutStep[];
  // a title line on top is the part's name, not a step (and must not decide the kind)
  const title = titleOf(all);
  const parsed = title ? all.slice(1) : all;
  let kind = kindFromSteps(parsed);
  if (keepKind && keepKind !== kind && kind === "main" && !MAIN_HEADER.test(text)) kind = keepKind;
  return { steps: kind === keepKind ? applyKind(parsed, kind) : parsed, kind, title };
}

/** A part written in the session window. Its first line, when it is a title ("MAIN: פירמידה" or just "פירמידה"), is its name. */
export function partFromText(text: string, sport: TrainingType): WorkoutPart | null {
  const { steps, kind, title } = stepsFromText(text, sport);
  if (!steps.length) return null;
  return { id: crypto.randomUUID(), name: title || nameFromText(text), kind, source: "written", steps };
}

/**
 * A part re-written in the session window, in the same place. A title line renames it (a renamed block part no longer
 * follows the saved block's name); with no title line a block part keeps its name and a written part takes its first line.
 */
export function rewritePart(part: WorkoutPart, text: string, sport: TrainingType): WorkoutPart {
  const { steps, kind, title } = stepsFromText(text, sport, part.kind);
  const name = title || (part.source === "written" ? nameFromText(text) || part.name : part.name);
  // the new text is the truth: no scale on top of it
  return { ...part, kind, steps, scale: undefined, scaleBy: undefined, name, blockId: name === part.name ? part.blockId : undefined };
}

/**
 * The part at `pct` % of its original amounts (100 = back to the original). Distances per repeat shrink, rounded to the
 * pool length for a swim (to 50 m otherwise, 0.1 km for km); when a distance cannot get shorter (4*25 in a 25 m pool),
 * the repeats go down instead. Times shrink too; rests stay. The originals stay on the steps, so another % starts from them.
 */
export function scalePart(part: WorkoutPart, pct: number, sport: TrainingType, poolLength = 25, by: ScaleBy = "distance"): WorkoutPart {
  const f = pct / 100;
  const steps = part.steps.map((s) => {
    const o = s.orig ?? { distance: s.distance, duration: s.duration, reps: s.reps, repsMax: s.repsMax, sets: s.sets };
    const back: WorkoutStep = { ...s, distance: o.distance, duration: o.duration, reps: o.reps, repsMax: o.repsMax, sets: o.sets };
    delete back.orig;
    if (pct === 100) return back;
    const out: WorkoutStep = { ...back, orig: o };
    const repeats = (o.reps ?? 1) > 1 ? "reps" : (o.sets ?? 1) > 1 ? "sets" : null;
    // fewer repeats, each as long as before (a step that is not repeated is shortened instead)
    if (by === "reps" && repeats) {
      out[repeats] = Math.max(1, Math.round((o[repeats] ?? 1) * f));
      // a range shrinks with it ("8-10" at 50% -> "4-5")
      if (repeats === "reps" && o.repsMax) {
        const top = Math.max(1, Math.round(o.repsMax * f));
        out.repsMax = top > (out.reps ?? 1) ? top : undefined;
      }
      return out;
    }
    if (s.mode === "distance" && o.distance) {
      let dist: number;
      if (s.unit === "km" || s.unit === "mi") dist = Math.max(0.1, Math.round(o.distance * f * 10) / 10);
      else {
        const q = sport === "swim" ? poolLength : 50;
        dist = Math.max(q, Math.round((o.distance * f) / q) * q);
      }
      // a repeat that cannot get shorter: fewer repeats instead
      const repKey = (o.reps ?? 1) > 1 ? "reps" : (o.sets ?? 1) > 1 ? "sets" : null;
      if (dist >= o.distance && repKey) {
        out[repKey] = Math.max(1, Math.round((o[repKey] ?? 1) * f));
        dist = o.distance;
      }
      out.distance = dist;
      if (o.duration) out.duration = roundTime(o.duration * (dist / o.distance), s.unit);
    } else if (s.mode === "time" && o.duration) {
      out.duration = roundTime(o.duration * f, s.unit);
    }
    return out;
  });
  return { ...part, steps, scale: pct === 100 ? undefined : pct, scaleBy: pct === 100 || by === "distance" ? undefined : by };
}

/** seconds to 5 s, minutes to whole minutes (at least 1), hours to a quarter */
function roundTime(v: number, unit?: string): number {
  if (unit === "s" || unit === "sec") return Math.max(5, Math.round(v / 5) * 5);
  if (unit === "h") return Math.max(0.25, Math.round(v * 4) / 4);
  return Math.max(1, Math.round(v));
}

/** The part's steps as text (a one-section part drops its header: the part already says its kind), its title on top. */
export const partText = (p: WorkoutPart) => {
  const body = blockPreviewText(p.steps);
  return p.name && isTitle(p.name) ? `${p.name}\n${body}` : body;
};

/** Meters and minutes of some steps (minutes only where the steps say a time). */
export function stepStats(steps: WorkoutStep[]): { meters: number; minutes: number } {
  let meters = 0;
  let minutes = 0;
  for (const s of steps) {
    if (s.exercise) continue; // gym exercise rows: counted below
    const mult = (s.sets ?? 1) * (s.reps ?? 1);
    if (s.mode === "distance" && s.distance) meters += (s.unit === "km" ? s.distance * 1000 : s.distance) * mult;
    if (s.duration && (s.mode === "time" || s.mode === "distance")) {
      const min = s.unit === "s" || s.unit === "sec" ? s.duration / 60 : s.unit === "h" ? s.duration * 60 : s.duration;
      minutes += min * mult;
    }
  }
  return { meters, minutes: Math.round(minutes + exerciseMinutes(steps)) };
}

/**
 * A part's minutes: the estimated time its block was given (at the part's %), else what its sets say. `blockMinutes`
 * is the block's time for a part added before parts kept it.
 */
export function partMinutes(p: WorkoutPart, blockMinutes?: number): number {
  const est = p.minutes ?? blockMinutes;
  if (est) return Math.max(1, Math.round((est * (p.scale ?? 100)) / 100));
  return stepStats(p.steps).minutes;
}

/** Meters and minutes of some parts: the blocks' estimated times count in the total. */
export function partsStats(parts: WorkoutPart[], blockMinutes?: (p: WorkoutPart) => number | undefined): { meters: number; minutes: number } {
  let meters = 0;
  let minutes = 0;
  for (const p of parts) {
    meters += stepStats(p.steps).meters;
    minutes += partMinutes(p, blockMinutes?.(p));
  }
  return { meters, minutes };
}

export const statsText = ({ meters, minutes }: { meters: number; minutes: number }, km: string, min: string) =>
  [meters > 0 ? `${(meters / 1000).toFixed(1)} ${km}` : "", minutes > 0 ? `${minutes} ${min}` : ""].filter(Boolean).join(" · ");

/** "1.2 km · 33 min" of a workout: its parts with their blocks' times. */
export const workoutStats = (steps: WorkoutStep[] = [], km: string, min: string) => statsText(partsStats(toParts(steps)), km, min);

/** "1.2 km · 33 min" — only what is known. */
export function statsLabel(steps: WorkoutStep[], km: string, min: string): string {
  const { meters, minutes } = stepStats(steps);
  return [meters > 0 ? `${(meters / 1000).toFixed(1)} ${km}` : "", minutes > 0 ? `${minutes} ${min}` : ""].filter(Boolean).join(" · ");
}

/** Steps of more than one sport: the parts list is read-only there (the editor knows the segments). */
export const isMultiSport = (steps: WorkoutStep[] = []) => new Set(steps.map((s) => s.sport).filter(Boolean)).size > 1;

/** The workout's name when the coach gave none: its core parts (not the warm-up / cool-down). */
export function autoTitle(parts: WorkoutPart[], label: (p: WorkoutPart) => string): string {
  const core = parts.filter((p) => p.kind !== "warmup" && p.kind !== "cooldown");
  const names = [...new Set((core.length ? core : parts).map(label).filter(Boolean))];
  const title = names.join(" + ");
  return title.length > 60 ? `${title.slice(0, 58)}…` : title;
}

/**
 * The workout with new parts. A title the coach typed stays; an empty or automatic one follows the parts.
 */
export function withParts(base: Training | TrainingSnapshot, prev: WorkoutPart[], next: WorkoutPart[], label: (p: WorkoutPart) => string): Training {
  const wasAuto = !base.title || base.title === autoTitle(prev, label);
  return { ...(base as Training), steps: fromParts(next), title: wasAuto ? autoTitle(next, label) : base.title };
}

/** A block brings its coaching plan along: an empty field is filled, list fields get the extra items (no duplicates). */
export function mergePlan(t: Training, b: WorkoutBlock): Training {
  const merge = (cur = "", add = "") => {
    const a = add.trim();
    if (!a || cur.includes(a)) return cur;
    return cur.trim() ? `${cur.trim()}\n${b.name}: ${a}` : a;
  };
  const mergeList = (cur = "", add = "") => {
    const have = cur.split("\n").map((x) => x.trim()).filter(Boolean);
    const extra = add.split("\n").map((x) => x.trim()).filter((x) => x && !have.includes(x));
    return [...have, ...extra].join("\n");
  };
  return {
    ...t,
    goal: merge(t.goal, b.goal),
    skills: mergeList(t.skills, b.skills),
    emphasis: mergeList(t.emphasis, b.emphasis),
    successCriteria: mergeList(t.successCriteria, b.successCriteria),
  };
}

/** The label of a workout on the board: its title, else its parts. */
export function workoutLabel(t: { title?: string; steps?: WorkoutStep[] } | undefined, label: (p: WorkoutPart) => string): string {
  if (!t) return "";
  return t.title || autoTitle(toParts(t.steps), label);
}
