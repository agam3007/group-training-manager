/**
 * Exercise steps (gym) as text and back:
 *   A. 4 x 6 Barbell Squat · 75% 1RM · R:2:00
 *   B1. 3 x 8 Pullups · BW
 *   B2. 3 x 0:40 Plank · R:1:30 — slow, full range
 * The letter is the exercise's place; a superset shares a letter (B1, B2).
 */
import type { Exercise, ExerciseLoad, LoadUnit, Muscle, SetType, WorkoutStep } from "@/shared/types";

/** the catalog exercise with this name (case and spaces ignored) */
export const findByName = (all: Exercise[], name: string) => {
  const key = name.trim().toLowerCase().replace(/\s+/g, " ");
  return all.find((e) => e.name.toLowerCase() === key);
};

export const isExerciseStep = (s: WorkoutStep) => !!s.exercise;

const LOWER_BODY: Muscle[] = ["quadriceps", "hamstrings", "glutes", "calves", "adductors", "abductors"];
/** one side of this exercise is a leg (lower body) or an arm; an exercise not in the catalog counts as legs */
export const limbOf = (e?: Exercise): "leg" | "arm" => (!e || e.primary.some((m) => LOWER_BODY.includes(m)) ? "leg" : "arm");
/** the text prefix of a one-sided exercise: SL (single leg) / SA (single arm) */
const SIDE_PREFIX = { leg: "SL", arm: "SA" } as const;
/** a gym workout built in the exercise table: every step is an exercise */
export const isExerciseList = (steps: WorkoutStep[]) => steps.length > 0 && steps.every(isExerciseStep);

/** "A", "B1", "B2", "C"… for each step: a superset shares a letter. Non-exercise steps get "". */
export function exerciseKeys(steps: WorkoutStep[]): string[] {
  const out: string[] = [];
  let letter = 0;
  for (let i = 0; i < steps.length; ) {
    if (!steps[i].exercise) {
      out.push("");
      i++;
      continue;
    }
    const g = steps[i].superset;
    let j = i + 1;
    if (g) while (j < steps.length && steps[j].exercise && steps[j].superset === g) j++;
    const L = letter < 26 ? String.fromCharCode(65 + letter) : `Z${letter - 25}`;
    letter++;
    for (let k = i; k < j; k++) out.push(j - i > 1 ? `${L}${k - i + 1}` : L);
    i = j;
  }
  return out;
}

/** 90 → "1:30", 45 → "45s" */
export const restText = (sec: number) => (sec >= 60 ? `${Math.floor(sec / 60)}:${String(Math.round(sec % 60)).padStart(2, "0")}` : `${Math.round(sec)}s`);
/** minutes → "0:40" */
export const clockText = (min: number) => {
  const sec = Math.round(min * 60);
  return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, "0")}`;
};

export function loadText(load?: ExerciseLoad): string {
  if (!load) return "";
  const v = load.value;
  switch (load.unit) {
    case "kg":
      return v != null ? `${v}kg` : "";
    case "pct1rm":
      return v != null ? `${v}% 1RM` : "";
    case "rpe":
      return v != null ? `RPE ${v}` : "";
    case "rir":
      return v != null ? `RIR ${v}` : "";
    case "bw":
      return v ? `BW +${v}kg` : "BW";
  }
}

/** the amount of one set: "6", "8-10", "0:40" */
export const amountText = (s: WorkoutStep) =>
  s.mode === "time" ? clockText(s.duration ?? 0) : s.reps != null ? `${s.reps}${s.repsMax ? `-${s.repsMax}` : ""}` : "";

/** one exercise step as a line of text */
export function exerciseLine(s: WorkoutStep, key = ""): string {
  const amount = amountText(s);
  const head = [s.sets ? `${s.sets}` : "", amount].filter(Boolean).join(" x ");
  const name = `${s.single ? `${SIDE_PREFIX[s.single]} ` : ""}${s.exercise?.name ?? ""}`;
  const parts = [`${key ? `${key}. ` : ""}${head ? `${head} ` : ""}${name}`.trim()];
  const load = loadText(s.load);
  if (load) parts.push(load);
  if (s.rest) parts.push(`R:${restText(s.rest)}`);
  return parts.join(" · ") + (s.notes?.trim() ? ` — ${s.notes.trim()}` : "");
}

// [letter.] [sets x] [amount ]name… — the amount is a time ("0:40") or reps ("8", "8-10"), and needs a space after it
// so a name that starts with a number ("3/4 Sit-Up") stays whole
const LINE = /^(?:([A-Z])(\d*)[.)]\s*)?(?:(\d+)\s*[x×*]\s*)?(?:(\d+:\d{2}|\d+(?:\s*[-–]\s*\d+)?)\s+)?(.*)$/i;

function parseLoad(seg: string): ExerciseLoad | null {
  let m: RegExpMatchArray | null;
  if ((m = seg.match(/^(\d+(?:\.\d+)?)\s*%\s*(?:1\s*RM)?$/i))) return { unit: "pct1rm", value: +m[1] };
  if ((m = seg.match(/^(\d+(?:\.\d+)?)\s*(?:kg|ק"ג|קג)$/i))) return { unit: "kg", value: +m[1] };
  if ((m = seg.match(/^(RPE|RIR)\s*(\d+(?:\.\d+)?)$/i))) return { unit: m[1].toLowerCase() as LoadUnit, value: +m[2] };
  if ((m = seg.match(/^BW(?:\s*\+\s*(\d+(?:\.\d+)?)\s*kg)?$/i))) return { unit: "bw", value: m[1] ? +m[1] : undefined };
  return null;
}

function parseRest(seg: string): number | null {
  const m = seg.match(/^R(?:EST)?\s*:?\s*(?:(\d+):(\d{2})|(\d+(?:\.\d+)?)\s*(s|sec|m|min)?)$/i);
  if (!m) return null;
  if (m[1] != null) return +m[1] * 60 + +m[2];
  return /^m/i.test(m[4] ?? "") ? +m[3] * 60 : +m[3];
}

/**
 * Text written as exercise lines back into exercise steps. A name of the catalog is linked to it (muscles known);
 * any other name stays as written. Section headers ("MAIN:") set the steps' section.
 */
export function parseExerciseText(text: string, catalog: Exercise[]): WorkoutStep[] {
  const out: WorkoutStep[] = [];
  let setType: SetType = "main";
  let group: { letter: string; id: string } | null = null;
  for (const raw of text.split("\n")) {
    const line = raw.trim();
    if (!line) continue;
    const header = line.match(/^([A-Z]+):$/);
    if (header) {
      setType = header[1].toLowerCase() as SetType;
      continue;
    }
    const m = line.match(LINE);
    if (!m) continue;
    const [, letter, num, setsS, amount, restOfLine] = m;
    const [body, ...noteParts] = restOfLine.split(" — ");
    const [nameSeg, ...segs] = body.split(" · ").map((x) => x.trim());
    // "SL Romanian Deadlift" = one leg at a time, "SA …" = one arm
    const side = nameSeg.match(/^(SL|SA)\s+(.+)$/i);
    const name = side ? side[2] : nameSeg || line;
    const ex = findByName(catalog, name);
    const step: WorkoutStep = {
      id: crypto.randomUUID(),
      setType,
      mode: amount?.includes(":") ? "time" : "reps",
      exercise: ex ? { id: ex.id, name: ex.name } : { name },
    };
    if (side) step.single = side[1].toUpperCase() === "SA" ? "arm" : "leg";
    if (setsS) step.sets = +setsS;
    if (amount?.includes(":")) {
      const [mm, ss] = amount.split(":");
      step.duration = +mm + +ss / 60;
      step.unit = "min";
    } else if (amount) {
      const [lo, hi] = amount.split(/[-–]/).map((x) => +x.trim());
      if (setsS || hi != null) {
        step.reps = lo;
        if (hi != null) step.repsMax = hi;
      } else step.sets = lo; // "3 Pushups" without "x": three sets of it
    }
    const extra: string[] = [];
    for (const seg of segs) {
      const load = parseLoad(seg);
      const rest = load ? null : parseRest(seg);
      if (load) step.load = load;
      else if (rest != null) step.rest = rest;
      else extra.push(seg);
    }
    const note = [...extra, noteParts.join(" — ")].filter(Boolean).join(" · ").trim();
    if (note) step.notes = note;
    // B1, B2…: one superset while the letter stays
    if (letter && num) {
      if (!group || group.letter !== letter.toUpperCase()) group = { letter: letter.toUpperCase(), id: crypto.randomUUID() };
      step.superset = group.id;
    } else group = null;
    out.push(step);
  }
  return out;
}

/** a set of reps takes ~3 s a rep; between exercises of a superset ~15 s */
const SEC_PER_REP = 3;
const SUPERSET_SWITCH = 15;

/** Estimated minutes of the exercise steps: work + rest of every set. */
export function exerciseMinutes(steps: WorkoutStep[]): number {
  let sec = 0;
  steps.forEach((s, i) => {
    if (!s.exercise) return;
    const sets = s.sets ?? 1;
    // one side at a time: the set is done twice
    const work = (s.mode === "time" ? (s.duration ?? 0) * 60 : (s.reps ?? 8) * SEC_PER_REP) * (s.single ? 2 : 1);
    const next = steps[i + 1];
    const rest = s.superset && next?.exercise && next.superset === s.superset ? SUPERSET_SWITCH : (s.rest ?? 0);
    sec += sets * (work + rest);
  });
  return sec / 60;
}

export const totalSets = (steps: WorkoutStep[]) => steps.reduce((n, s) => n + (s.exercise ? (s.sets ?? 1) : 0), 0);

/** Text where every line is an exercise line ("A. …", "B1. …") or a section header: the exercise table wrote it. */
export const looksLikeExerciseText = (text: string) => {
  const lines = text.split("\n").map((l) => l.trim()).filter((l) => l && !/^[A-Z]+:$/.test(l));
  return lines.length > 0 && lines.every((l) => /^[A-Z]\d*\.\s/.test(l));
};

/** A new step for an exercise: 3 sets of 10 (or 30 s), 1 minute rest; body-only / band exercises are body weight. */
export function newExerciseStep(e: Exercise, setType: WorkoutStep["setType"] = "main"): WorkoutStep {
  const bw = e.equipment === "body only" || e.equipment === "bands";
  return {
    id: crypto.randomUUID(),
    setType,
    exercise: { id: e.id, name: e.name },
    sets: 3,
    ...(e.timed ? { mode: "time" as const, duration: 0.5, unit: "min" as const } : { mode: "reps" as const, reps: 10 }),
    rest: 60,
    load: { unit: bw ? "bw" : "kg" },
  };
}
