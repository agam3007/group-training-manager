/** "gym" = strength / gym work (no distance, sets x reps) */
export type TrainingType = "swim" | "run" | "bike" | "gym";

export type SetType =
  | "warmup"
  | "main"       // הוסף (נדרש לפארסר)
  | "technique"  // הוסף (נדרש לפארסר)
  | "cooldown"
  | "drill"
  | "steady"
  | "interval2"
  | "interval3"
  | "rampup"
  | "rampdown";

// הרחבת היחידות כדי שיתמכו בכל מה שהפארסר מחלץ מהטקסט
export type Unit = "m" | "km" | "mi" | "min" | "s" | "sec" | "h" | "time" | "reps";

export interface EnduranceSet {
  id: string;
  setType: SetType;
  
  sets?: number; // 🎯 תוקן: נוסף כדי לתמוך במכפיל הראשי (למשל 5 *)
  reps?: number; // תומך במכפיל המשני (למשל 5 * 4 *)
  /** the top of a range ("2-3 סטים", "8-10 לאנג'ים"): `reps` is the bottom, which totals count */
  repsMax?: number;

  /** multi-sport: the segment this step belongs to; unset = the training's own sport */
  sport?: TrainingType;

  mode: "distance" | "time" | "reps" | "rest" | "text"; 
  distance?: number;
  duration?: number;
  unit?: Unit;     // מעודכן לתמוך בכל היחידות

  rest?: number;
  intensity?: string; 
  equipment?: string;
  stroke?: string;
  /** the stroke word as the coach wrote it (e.g. a Hebrew name); shown back instead of the code */
  strokeLabel?: string;
  tags?: string[];
  movement?: string;
  notes?: string;
  /** efforts inside this step's time ("20 min 50% FTP + 2 * 1 min climax" → "2 * 1 min climax"): part of it, not added */
  inserts?: string;
  
  _hasBreakdownLine?: boolean; // 🎯 מומלץ להוסיף: משמש את הפארסר מאחורי הקלעים לשבירת שורות

  /** the part of the workout this step belongs to (a block dropped on the board, or a part written in the session window) */
  part?: StepPart;
  /** the amounts before the part was scaled (see StepPart.scale), so another % starts from the original */
  orig?: { distance?: number; duration?: number; reps?: number; repsMax?: number; sets?: number };

  /**
   * Gym: the step is one exercise of the exercise table. `sets` × `reps` (mode "reps", `repsMax` = top of a range)
   * or `sets` × `duration` minutes (mode "time"); `rest` = seconds after each set.
   */
  exercise?: ExerciseRef;
  /** gym: the load of each set */
  load?: ExerciseLoad;
  /** gym: steps with the same id are a superset, done back to back (rest after the last one) */
  superset?: string;
  /** gym: one leg / one arm at a time (SL RDL, single-arm row); the reps are per side */
  single?: "leg" | "arm";

  /** a test's measured step: its lap gives the result (A, and B for a two-segment result such as CSS) */
  measure?: "A" | "B";
}

/** An exercise of the catalog (id = the catalog's id) or one the coach wrote (no id: no muscles known). */
export interface ExerciseRef {
  id?: string;
  name: string;
}

/** kg, % of one-rep max, RPE (1–10), reps in reserve, or body weight (no number, or extra kg) */
export type LoadUnit = "kg" | "pct1rm" | "rpe" | "rir" | "bw";
export interface ExerciseLoad {
  unit: LoadUnit;
  value?: number;
}

/** A named part of a workout. Steps of one part share it; a workout with no parts is split by its section headers instead. */
export interface StepPart {
  id: string;
  /** the block's name, or the first line of a written part ("" = an unnamed section) */
  name: string;
  kind: "warmup" | "technique" | "main" | "cooldown" | "other";
  /** "block": copied from a saved block; "written": written in the session window */
  source?: "block" | "written";
  /** the saved block this part was copied from: renaming the block renames the part in sessions that have not passed */
  blockId?: string;
  /** % of the original amounts (distances / times) this part is done at; unset = 100 */
  scale?: number;
  /** how the % was reached: shorter distances (default) or fewer repeats */
  scaleBy?: ScaleBy;
  /** the estimated time (minutes) of the block the part came from, at 100 %; counts in the workout's total */
  minutes?: number;
}

export interface StrengthExercise {
  id: string;
  name: string;
  sets: number;
  reps: number;
  weight?: string;
}

export type WorkoutStep = EnduranceSet;

/** who a workout or block is meant for */
export type Level = "beginner" | "intermediate" | "advanced" | "competitive";
export const LEVELS: Level[] = ["beginner", "intermediate", "advanced", "competitive"];

export interface Training {
  creationDate: Date;
  id: string;
  title: string;
  description: string;
  type: TrainingType;
  steps: WorkoutStep[];
  equipment?: string[];
  notes?: string;
  duration?: number;
  folderId?: string;
  /** coaching plan, all optional */
  goal?: string;
  skills?: string;
  emphasis?: string;
  successCriteria?: string;
  /** levels it fits (several allowed) and free text on who it is for */
  levels?: Level[];
  audience?: string;
  /**
   * A session's workout: what the coach added to the plan herself. The plan fields above = what the session's blocks say
   * + this, so removing a block takes its lines away and keeps the coach's own.
   */
  ownPlan?: OwnPlan;
  /** the workout is a test of this protocol (its measured steps carry `measure`) */
  test?: { protocolId: string; name: string };
}

/** how a part is made smaller or bigger: each repeat shorter/longer, or fewer/more repeats */
export type ScaleBy = "distance" | "reps";

export interface OwnPlan {
  goal?: string;
  skills?: string;
  emphasis?: string;
  successCriteria?: string;
  /** the coach's emphases per level of the session (subgroupId → lines); `emphasis` then holds the ones for every level */
  levelEmphasis?: Record<string, string>;
}

export type TrainingSnapshot = Pick<
  Training,
  "id" | "title" | "description" | "type" | "steps" | "notes" | "duration" | "creationDate" | "goal" | "skills" | "emphasis" | "successCriteria" | "levels" | "audience" | "ownPlan" | "test"
>;

export type TrainingAssignment = {
  id: string;
  trainingId: string;
  trainingSnapshot?: TrainingSnapshot;
  athleteId?: string;
  groupId?: string;
  startTime: Date;
  endTime?: Date;
  notes?: string;
  status: "ATTENDED" | "MISSED" | "SICK" | "INJURED" | "PENDING" | "LATE";
  createdAt: Date;
  updatedAt: Date;
};