import type { SessionOccurrence, TrainingSnapshot, WorkoutStep } from "@/shared/types";

/**
 * The load engine (doc 18 §11): ONE place that turns sessions into a "load" number. The board's plan bar and the
 * admin board's health layer read it from here, so a different method can replace it without touching them.
 * Methods: duration in hours (a workout's own length, else the slot length), and session RPE (sRPE): minutes x how
 * hard (RPE 1–10). The method is chosen per organisation in the settings.
 */
export interface LoadMethod {
  id: string;
  /** i18n key of the name shown in the settings */
  labelKey: string;
  /** i18n key of the unit shown next to the number */
  unitKey: string;
  /** the planned load of a session */
  of: (session: Pick<SessionOccurrence, "startTime" | "endTime" | "plannedTraining">) => number;
  /**
   * The load of a session that was done: `rpe` = how hard it was (the athlete's, or the coach's estimate for the
   * group); `performed` = what was done when it was written down. Without them it is the planned load.
   */
  done: (session: Pick<SessionOccurrence, "startTime" | "endTime" | "plannedTraining">, rpe?: number, performed?: TrainingSnapshot) => number;
}

const minutesOf = (s: Pick<SessionOccurrence, "startTime" | "endTime" | "plannedTraining">, training = s.plannedTraining) =>
  training?.duration || s.plannedTraining?.duration || (new Date(s.endTime).getTime() - new Date(s.startTime).getTime()) / 60000;

const duration: LoadMethod = {
  id: "duration",
  labelKey: "load.duration",
  unitKey: "plan.h",
  of: (s) => minutesOf(s) / 60,
  done: (s, _rpe, performed) => minutesOf(s, performed) / 60,
};

// ---- how hard a planned workout is, from the zones written in it (decided 2026-12-28) ----
const ZONE_RPE: Record<string, number> = { Z1: 2, Z2: 3, Z3: 5, Z4: 7, Z5: 9, V1: 2, V2: 3, V3: 5, V4: 7, V5: 9 };
const WORD_RPE: Record<string, number> = { EASY: 3, SLOW: 3, THRESHOLD: 7, HARD: 8, FAST: 8, SPRINT: 9, ALLOUT: 9, MAX: 9 };
/** a workout with no zones written counts as moderate */
export const DEFAULT_RPE = 4;

function stepRpe(step: WorkoutStep): number | undefined {
  if (step.load?.unit === "rpe" && step.load.value) return step.load.value;
  const i = step.intensity?.toUpperCase().trim();
  if (!i) return undefined;
  if (ZONE_RPE[i]) return ZONE_RPE[i];
  if (WORD_RPE[i]) return WORD_RPE[i];
  const pct = /^(\d{2,3})%/.exec(i); // "85% FTP", "75%"
  if (pct) {
    const p = Number(pct[1]);
    return p <= 55 ? 2 : p <= 75 ? 3 : p <= 90 ? 5 : p <= 105 ? 7 : 9;
  }
  return undefined;
}

/** how much of the workout a step is: its minutes, else its distance, else one share */
function stepWeight(s: WorkoutStep): number {
  const mult = (s.sets ?? 1) * (s.reps ?? 1);
  if (s.duration && (s.mode === "time" || s.mode === "distance")) {
    const min = s.unit === "s" || s.unit === "sec" ? s.duration / 60 : s.unit === "h" ? s.duration * 60 : s.duration;
    return min * mult;
  }
  if (s.mode === "distance" && s.distance) return ((s.unit === "km" ? s.distance * 1000 : s.distance) / 100) * mult;
  return mult;
}

/** The planned RPE of a workout: the zones of its steps, weighted by their length; steps without one count as 4. */
export function plannedRpe(training?: TrainingSnapshot): number {
  const steps = training?.steps ?? [];
  let sum = 0;
  let weight = 0;
  let zoned = false;
  for (const st of steps) {
    if (st.mode === "text") continue; // a heading or a note line
    const r = st.mode === "rest" ? 1 : stepRpe(st);
    if (r !== undefined && st.mode !== "rest") zoned = true;
    const w = stepWeight(st);
    sum += (r ?? DEFAULT_RPE) * w;
    weight += w;
  }
  return zoned && weight > 0 ? sum / weight : DEFAULT_RPE;
}

const srpe: LoadMethod = {
  id: "srpe",
  labelKey: "load.srpe",
  unitKey: "load.pts",
  of: (s) => minutesOf(s) * plannedRpe(s.plannedTraining),
  done: (s, rpe, performed) => minutesOf(s, performed) * (rpe || plannedRpe(performed ?? s.plannedTraining)),
};

export const LOAD_METHODS: Record<string, LoadMethod> = { [srpe.id]: srpe, [duration.id]: duration };
export const DEFAULT_LOAD_METHOD = srpe.id;

/** the organisation's choice (settings > training); set once at start and when it changes */
let active = DEFAULT_LOAD_METHOD;
export const setActiveLoadMethod = (id: string) => {
  active = LOAD_METHODS[id] ? id : DEFAULT_LOAD_METHOD;
};

export const getLoadMethod = (id: string = active): LoadMethod => LOAD_METHODS[id] ?? srpe;

/** Load of the sessions that count (not cancelled) under the chosen method. */
export function totalLoad(sessions: SessionOccurrence[], methodId?: string): number {
  const m = getLoadMethod(methodId);
  return sessions.filter((s) => s.status !== "cancelled").reduce((sum, s) => sum + m.of(s), 0);
}
