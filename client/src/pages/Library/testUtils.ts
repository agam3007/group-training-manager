import type { TestSport, WorkoutStep } from "@/shared/types";
import { workoutStepsToText } from "@/components/calendar/components/trainingPopup/utils";

export const SPORT_COLOR: Record<TestSport, string> = { bike: "#7C3AED", run: "#16A34A", swim: "#0EA5E9" };

/** a step's own line (the section header the text tool writes is dropped) */
export const stepLabel = (s: WorkoutStep) =>
  workoutStepsToText([{ ...s, measure: undefined } as never])
    .split("\n")
    .filter((l) => l.trim() && !/^[A-Z ]+:$/.test(l.trim()))
    .join(" · ");

/** steps that make a lap on the watch (not a heading line, not a gym exercise) */
export const isLapStep = (s: WorkoutStep) => s.mode !== "text" && !s.exercise;
