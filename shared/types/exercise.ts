/** The 17 muscle groups of the exercise catalog (free-exercise-db). */
export type Muscle =
  | "chest"
  | "shoulders"
  | "triceps"
  | "biceps"
  | "forearms"
  | "lats"
  | "middle back"
  | "traps"
  | "lower back"
  | "abdominals"
  | "glutes"
  | "quadriceps"
  | "hamstrings"
  | "calves"
  | "adductors"
  | "abductors"
  | "neck";

export const MUSCLE_LIST: Muscle[] = [
  "chest", "shoulders", "triceps", "biceps", "forearms", "lats", "middle back", "traps", "lower back",
  "abdominals", "glutes", "quadriceps", "hamstrings", "calves", "adductors", "abductors", "neck",
];

export const EQUIPMENT_LIST = [
  "barbell", "dumbbell", "body only", "cable", "machine", "kettlebells", "bands", "medicine ball", "exercise ball", "e-z curl bar", "foam roll", "other",
] as const;
export type Equipment = (typeof EQUIPMENT_LIST)[number];

/** An exercise of the catalog, or one the organisation added (`custom`). */
export interface Exercise {
  id: string;
  name: string;
  equipment: string;
  primary: Muscle[];
  secondary: Muscle[];
  category?: string;
  level?: string;
  mechanic?: string;
  /** one of the common gym exercises: listed first */
  common?: boolean;
  /** done for a time (plank, carry) rather than reps */
  timed?: boolean;
  /** added by the organisation */
  custom?: boolean;
}
