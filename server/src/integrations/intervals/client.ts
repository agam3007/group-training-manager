/**
 * Intervals.icu REST API with an API key (Basic auth, user "API_KEY"). The key is the coach's own
 * (INTERVALS_API_KEY): athlete "0" = her own account; other athletes are reached by their Intervals id ("i12345")
 * once they follow her as coach there.
 */
const BASE = "https://intervals.icu/api/v1";

export class IntervalsError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

export function intervalsConfigured(): boolean {
  return !!process.env.INTERVALS_API_KEY;
}

async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
  const key = process.env.INTERVALS_API_KEY;
  if (!key) throw new IntervalsError(503, "INTERVALS_API_KEY is not set");
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: {
      Authorization: `Basic ${Buffer.from(`API_KEY:${key}`).toString("base64")}`,
      "Content-Type": "application/json",
      Accept: "application/json",
      "User-Agent": "GroupTrainingManager/1.0",
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new IntervalsError(res.status, `Intervals ${method} ${path}: ${res.status} ${text.slice(0, 300)}`);
  }
  if (res.status === 204) return undefined as T;
  const text = await res.text();
  return (text ? JSON.parse(text) : undefined) as T;
}

/** a planned workout on the athlete's Intervals calendar */
export interface IntervalsEvent {
  id?: number;
  category: "WORKOUT" | "NOTE";
  /** local time, "2026-12-30T07:00:00" */
  start_date_local: string;
  type?: string;
  name: string;
  description?: string;
  /** seconds */
  moving_time?: number;
  external_id?: string;
  workout_doc?: unknown;
}

/** a completed activity (field names as Intervals returns them; all optional) */
export interface IntervalsActivity {
  id: string;
  start_date_local?: string;
  /** UTC, "2026-12-28T09:26:25Z" */
  start_date?: string;
  type?: string;
  name?: string;
  moving_time?: number;
  elapsed_time?: number;
  distance?: number;
  average_heartrate?: number;
  max_heartrate?: number;
  icu_training_load?: number;
  icu_rpe?: number;
  feel?: number;
  paired_event_id?: number;
  source?: string;
}

/** one interval of an activity (`GET /activity/{id}?intervals=true` → icu_intervals): laps pressed or the workout's steps */
export interface IntervalsInterval {
  type?: string;
  start_index?: number;
  moving_time?: number;
  elapsed_time?: number;
  distance?: number;
  average_watts?: number;
  average_heartrate?: number;
  max_heartrate?: number;
  average_speed?: number;
}

/** an athlete's settings for some activity types: thresholds and zones */
export interface IntervalsSportSettings {
  id: number;
  types: string[];
  ftp?: number | null;
  power_zones?: number[] | null;
  power_zone_names?: string[] | null;
  lthr?: number | null;
  max_hr?: number | null;
  hr_zones?: number[] | null;
  hr_zone_names?: string[] | null;
  /** meters per second */
  threshold_pace?: number | null;
  pace_zones?: number[] | null;
  pace_zone_names?: string[] | null;
}

export const intervals = {
  athlete: (id = "0") => call<{ id: string; name?: string }>("GET", `/athlete/${id}`),
  createEvent: (athlete: string, ev: IntervalsEvent) => call<IntervalsEvent>("POST", `/athlete/${athlete}/events`, ev),
  updateEvent: (athlete: string, id: number, ev: IntervalsEvent) => call<IntervalsEvent>("PUT", `/athlete/${athlete}/events/${id}`, ev),
  getEvent: (athlete: string, id: number) => call<IntervalsEvent>("GET", `/athlete/${athlete}/events/${id}`),
  deleteEvent: (athlete: string, id: number) => call<void>("DELETE", `/athlete/${athlete}/events/${id}`),
  /** dates "YYYY-MM-DD", both inclusive */
  activities: (athlete: string, oldest: string, newest: string) =>
    call<IntervalsActivity[]>("GET", `/athlete/${athlete}/activities?oldest=${oldest}&newest=${newest}`),
  activityIntervals: async (activityId: string) =>
    (await call<{ icu_intervals?: IntervalsInterval[] }>("GET", `/activity/${activityId}?intervals=true`))?.icu_intervals ?? [],
  sportSettings: (athlete: string) => call<IntervalsSportSettings[]>("GET", `/athlete/${athlete}/sport-settings`),
  updateSportSettings: (athlete: string, id: number, body: Partial<IntervalsSportSettings>) =>
    call<IntervalsSportSettings>("PUT", `/athlete/${athlete}/sport-settings/${id}`, body),
};
