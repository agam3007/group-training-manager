import type { Exercise, Muscle, WorkoutStep } from "@/shared/types";
import { MUSCLE_LIST } from "@/shared/types";
import type { Region } from "./bodyMapData";

/** where each catalog muscle is drawn on the body map */
export const MUSCLE_REGIONS: Record<Muscle, Region[]> = {
  chest: ["chest"],
  shoulders: ["front-deltoids", "back-deltoids"],
  triceps: ["triceps"],
  biceps: ["biceps"],
  forearms: ["forearm"],
  lats: ["upper-back"],
  "middle back": ["upper-back"],
  traps: ["trapezius"],
  "lower back": ["lower-back"],
  abdominals: ["abs", "obliques"],
  glutes: ["gluteal"],
  quadriceps: ["quadriceps"],
  hamstrings: ["hamstring"],
  calves: ["calves"],
  adductors: ["adductor"],
  abductors: ["abductors"],
  neck: ["neck"],
};

/** the muscles drawn on a region (the upper back holds both lats and middle back) */
export const REGION_MUSCLES: Partial<Record<Region, Muscle[]>> = {};
for (const m of MUSCLE_LIST) for (const r of MUSCLE_REGIONS[m]) (REGION_MUSCLES[r] ??= []).push(m);

export const regionsOf = (muscles: Muscle[]): Set<Region> => new Set(muscles.flatMap((m) => MUSCLE_REGIONS[m] ?? []));

export interface MuscleWork {
  /** sets where the muscle is a primary mover */
  primary: number;
  /** sets where it helps */
  secondary: number;
  /** names of the exercises that work it */
  exercises: string[];
}

/** a primary set counts 1, a secondary set ½ */
export const workScore = (w?: MuscleWork) => (w ? w.primary + w.secondary / 2 : 0);

/** Sets per muscle of the exercise steps of a workout. */
export function muscleWork(steps: WorkoutStep[], find: (id: string) => Exercise | undefined): Partial<Record<Muscle, MuscleWork>> {
  const out: Partial<Record<Muscle, MuscleWork>> = {};
  const add = (m: Muscle, sets: number, key: "primary" | "secondary", name: string) => {
    const w = (out[m] ??= { primary: 0, secondary: 0, exercises: [] });
    w[key] += sets;
    if (!w.exercises.includes(name)) w.exercises.push(name);
  };
  for (const s of steps) {
    const ex = s.exercise?.id ? find(s.exercise.id) : undefined;
    if (!ex) continue;
    const sets = s.sets ?? 1;
    for (const m of ex.primary) add(m, sets, "primary", ex.name);
    for (const m of ex.secondary) add(m, sets, "secondary", ex.name);
  }
  return out;
}

/** the map's color for a muscle score: 0, up to 3, 6, 10, more */
export const shadeOf = (v: number) =>
  v <= 0 ? "var(--st-m0)" : v <= 3 ? "var(--st-m1)" : v <= 6 ? "var(--st-m2)" : v <= 10 ? "var(--st-m3)" : "var(--st-m4)";
