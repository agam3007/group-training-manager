import type { Level, TrainingType, WorkoutStep } from "./training";

export type BlockKind = "warmup" | "technique" | "main" | "cooldown" | "other";

/** A reusable part of a workout (fixed warm-up, technique block, cool-down...). Inserting it into a workout copies the steps. */
export interface WorkoutBlock {
  id: string;
  name: string;
  kind: BlockKind;
  sport: TrainingType;
  steps: WorkoutStep[];
  notes?: string;
  /** coaching plan, all optional */
  goal?: string;
  skills?: string;
  emphasis?: string;
  successCriteria?: string;
  levels?: Level[];
  /** estimated minutes */
  duration?: number;
  /** a blocks folder (Folder.scope = "blocks") */
  folderId?: string;
  audience?: string;
  createdAt?: string;
}
