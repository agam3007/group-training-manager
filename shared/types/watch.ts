import type { TrainingType } from "./training";

/**
 * Workouts to the athlete's watch and what the watch recorded back, through Intervals.icu (doc: board-watch-sync
 * wireframe). The provider field leaves room for a direct Garmin link later.
 */
export type WatchProvider = "intervals";

/** what a zone ("Z2") of a sport is measured by on the watch */
export type ZoneTarget = "HR" | "POWER" | "PACE";

/** An athlete linked to their account at the provider (id = athlete id). */
export interface WatchLink {
  id: string;
  athleteId: string;
  provider: WatchProvider;
  /** the athlete's id at the provider ("i825028") */
  externalId: string;
  /** what Z1–Z5 of each sport mean on the watch; unset = run/bike by heart rate */
  targets?: Partial<Record<TrainingType, ZoneTarget>>;
  /** per sport, a second measure written as text in each zone step ("קצב 5׳35–6׳10" next to a heart-rate target) */
  cues?: Partial<Record<TrainingType, ZoneTarget>>;
  /** send every workout written for the athlete (and its changes) to the watch on its own */
  autoSend: boolean;
  linkedAt: string;
  /** the last time activities were pulled */
  pulledAt?: string;
}

/** One session sent to the watch (id = `${occurrenceId}__${athleteId}`). */
export interface WatchEvent {
  id: string;
  occurrenceId: string;
  athleteId: string;
  provider: WatchProvider;
  /** the planned workout's id at the provider */
  eventId: number;
  /** what was sent, to skip sending the same again */
  hash: string;
  start: string;
  sentAt: string;
}

/** An activity the watch recorded (id = `${provider}-${externalId}`). */
export interface DeviceActivity {
  id: string;
  provider: WatchProvider;
  externalId: string;
  athleteId: string;
  /** our sport, when the activity's type maps to one */
  sport?: TrainingType;
  /** the provider's type ("Run", "VirtualRide", "WeightTraining") */
  type?: string;
  name?: string;
  /** local start time as the provider gives it ("2026-12-28T11:26:25") */
  startLocal: string;
  /** the start as an instant (ISO, UTC) */
  start?: string;
  /** seconds */
  movingTime?: number;
  elapsedTime?: number;
  /** meters */
  distance?: number;
  avgHr?: number;
  maxHr?: number;
  /** the provider's training load */
  load?: number;
  /** the session it belongs to; unset = done but not planned (a grey block on the board) */
  occurrenceId?: string;
  /** the coach hid it from the board */
  ignored?: boolean;
  pulledAt: string;
}

/** The watch link of an athlete as the board shows it. */
export interface WatchStatus {
  /** the server has a provider key: the watch can be used at all */
  configured: boolean;
  link?: WatchLink;
}

export interface WatchSyncResult {
  sent: number;
  removed: number;
  pulled: number;
  matched: number;
  unplanned: number;
  at: string;
  errors?: string[];
}
