// types/periodization.ts

import type { TrainingSnapshot } from "./training";

export type SportType = "Triathlon" | "Swimming" | "Running" | "Cycling";

export interface Program {
  id: string;
  name: string;
  assigneeType: "Group" | "Individual";
  assigneeName: string;
  /** id of the group / athlete (set by the server from the name; the name stays for old data) */
  assigneeId?: string;
  sport: SportType;
  startDate: string; // ISO
  endDate: string;   // ISO
  // Duration can be defined by explicit dates or by number of weeks
  durationType?: "dates" | "weeks";
  weeks?: number;
  mainGoal: string;
  level: "Beginner" | "Intermediate" | "Elite";
  createdAt: string;
  macroEvents?: MacroEvent[];
}

export interface MacroEvent {
  id: string;
  type: "A-Race" | "B-Race" | "Training Camp" | "C-Race" | "Test";
  name: string;
  date: string; // ISO
  endDate?: string; // ISO
  location?: string;
  notes?: string;
}

export interface MesoIntensityDistribution {
  Z1_Z2: number;
  Z3: number;
  Z4_Z5: number;
}

export interface ZoneDistribution {
  Z1: number;
  Z2: number;
  Z3: number;
  Z4: number;
  Z5: number;
}

export interface WeeklyStats {
  weekStart: string; // ISO
  weekEnd: string;   // ISO
  targetVolume: number;
  actualVolume: number;
  targetDistribution: ZoneDistribution;
  actualDistribution: ZoneDistribution;
}

export interface MesoBlock {
  id: string;
  name: string;
  startDate: string; // ISO
  endDate: string;   // ISO
  loadingPattern: "3:1" | "2:1" | "Custom";
  startVolume: number;
  weeklyVolumes: number[];
  intensityDistribution: MesoIntensityDistribution;
  weeklyStats?: WeeklyStats[];
}

export interface MesoPhase {
  id: string;
  phaseType: "Base" | "Build" | "Peak" | "Taper";
  startDate: string;
  endDate: string;
  targetVolumeHours: number;
  loadingPattern: string; // e.g. "3:1"
  intensityDistribution: string; // e.g. "80/20"
}

export interface WeeklyTarget {
  id: string;
  weekStart: string; // ISO
  weekEnd: string;   // ISO
  targetVolumeHours: number;
  focus: string; // e.g. "Endurance", "Speed"
  notes?: string;
}

export interface PlanBlock extends MesoBlock {
  planId?: string;
}

export interface TrainingPlan {
  id: string;
  programId: string;
  name: string;
  description?: string;
  createdAt: string;
  updatedAt?: string;
  blocks: PlanBlock[];
}

// New architecture types for program templates and schedule data
export interface ProgramTemplate {
  id: string;
  name: string;
  sport: SportType;
  durationType: "dates" | "weeks";
  startDate?: string; // required only if durationType === 'dates'
  weeksLength?: number; // required only if durationType === 'weeks'
  assigneeType?: "Group" | "Individual";
  assigneeName?: string;
  mainGoal?: string;
  level?: "Beginner" | "Intermediate" | "Elite";
  createdAt: string;
  macroEvents?: MacroEvent[];
}

export interface ProgramMesoBlock {
  id: string;
  programId: string;
  name: string;
  order: number;
  startWeekNumber: number;
  durationWeeks: number;
  loadingPattern: "3:1" | "2:1" | "Custom";
  intensityDistribution: MesoIntensityDistribution;
}

export interface PlannedWeek {
  id: string;
  mesoBlockId: string;
  weekNumber: number;
  targetVolumeHours: number;
  targetDistribution: ZoneDistribution;
  focus: string;
  /** the sports with a deload this week (swim / bike / run / gym); the whole week is a deload through `focus` */
  deloadSports?: string[];
}

export interface ScheduledWorkout {
  id: string;
  programId: string;
  plannedWeekId: string;
  workoutLibraryId: string;
  trainingSnapshot?: TrainingSnapshot;
  /** for an empty slot (no workout yet): what the session should be, so the board can show it */
  sport?: "swim" | "run" | "bike";
  plannedMinutes?: number;
  plannedZoneDistribution?: Record<string, number>;
  /** the plan editor's label (Swim / Bike / Run / Brick / Strength); `sport` is its swim/run/bike mapping */
  plannedSport?: string;
  focus?: string; // free text, e.g. "intervals Z4"
  weekNumber: number;
  dayOfWeek: number; // 1-7
  date?: string;
  status: "Planned" | "Completed" | "Missed" | "Skipped";
  actualDuration?: number;
  athleteNotes?: string;
}

/** What the season plan says about one calendar week of a group / athlete (shown on the board). */
export interface ProgramWeekContext {
  programId: string;
  programName: string;
  mainGoal: string;
  ownerType: "group" | "athlete";
  ownerId: string;
  /** the plan applies to this athlete through their group, not personally */
  viaGroup?: boolean;
  weekNumber: number;
  totalWeeks: number;
  /** Base / Build / Peak / Taper (a manual week format wins over the block name) */
  phase: string;
  blockName: string;
  loadingPattern: string;
  deload: boolean;
  /** the sports with a deload this week (the season plan's week settings) */
  deloadSports?: string[];
  targetVolumeHours?: number;
  targetDistribution?: ZoneDistribution;
  focus?: string;
  anchors: { id: string; title: string; kind: string; priority?: string; date: string; daysLeft: number }[];
  /** the week's empty slots in the plan ("a session here, content to be filled"): shown on the board as placeholders */
  /** the plan weeks around this one (for the season strip on the board) */
  strip: { weekNumber: number; monday: string; phase: string; deload: boolean; deloadSports?: string[]; targetVolumeHours?: number; race?: "A" | "B" | "C"; state: "done" | "current" | "planned" }[];
  /** scheduled workouts (empty or not) the plan has in this week: 0 = no skeleton defined */
  weekItems: number;
  skeleton: { id: string; date: string; dayOfWeek: number; sport?: "swim" | "run" | "bike"; plannedMinutes?: number; focus?: string }[];
}

/** What the season plan says about one calendar week, for a row of the board's weeks view. */
export interface ProgramWeekMark {
  /** YYYY-MM-DD of the Monday */
  monday: string;
  programId: string;
  weekNumber: number;
  phase: string;
  deload: boolean;
  deloadSports?: string[];
}
