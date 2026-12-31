/**
 * Test protocols (wireframe design/wireframes/test-protocols.html): a coach builds a test like a block (its steps go to
 * the watch, one lap per step), marks the measured step(s) A (and B), and says what is calculated from them. When the
 * test is done, the lap of each measured step gives the result; the coach confirms it, and it is saved on the athlete
 * with the zones it suggests.
 *
 * The calculation lives here so the server (laps from the watch) and the client (manual entry) give the same numbers.
 */
import type { TrainingType, WorkoutStep } from "./training";

export type TestSport = Exclude<TrainingType, "gym">;
export type TestSegment = "A" | "B";

/**
 * What a result is made of:
 * avgPower / avgHr / maxHr / avgPace / time / distance of segment A (or B), or `twoSegPace`: the pace between two
 * segments, (time A − time B) for (distance A − distance B), as CSS (400 + 200) or a critical speed.
 */
export type TestMetric = "avgPower" | "avgHr" | "maxHr" | "avgPace" | "time" | "distance" | "twoSegPace";
export const TEST_METRICS: TestMetric[] = ["avgPower", "avgHr", "maxHr", "avgPace", "time", "distance", "twoSegPace"];

/** the athlete's zones this result sets (Athlete.zones[sport][measure]) */
export type ZoneMeasure = "power" | "hr" | "pace";

export interface TestResultDef {
  id: string;
  /** "FTP", "דופק סף", "CSS" */
  name: string;
  metric: TestMetric;
  segment: TestSegment;
  /** % applied to the measured value (FTP = 95 % of the 20 minutes) */
  factor: number;
  /**
   * Zones from the result: each zone's top as % of the result. Pace: % of the result's speed (zone 1 = slower than
   * the first), as Intervals.icu counts pace zones.
   */
  zones?: { measure: ZoneMeasure; pcts: number[] };
}

export interface TestProtocol {
  id: string;
  name: string;
  sport: TestSport;
  /** what the athlete is told */
  instructions?: string;
  /** the steps as the coach wrote them (the editor's text) */
  text?: string;
  /** the steps; measured ones carry `measure` */
  steps: WorkoutStep[];
  results: TestResultDef[];
  folderId?: string;
  /** moved from the old test catalog of the settings (it had a name and zones only) */
  fromCatalog?: boolean;
  createdAt?: string;
  updatedAt?: string;
}

/** One lap (Intervals interval) of the activity of a test. */
export interface TestLap {
  index: number;
  /** seconds (moving time) */
  sec: number;
  meters?: number;
  avgPower?: number;
  avgHr?: number;
  maxHr?: number;
}

/** What a measured segment holds: from the laps chosen, or typed by hand. */
export interface SegmentData {
  sec?: number;
  meters?: number;
  avgPower?: number;
  avgHr?: number;
  maxHr?: number;
}

/** What the protocol expects of a segment (from its steps): the planned length, how many laps it is. */
export interface SegmentPlan {
  sec?: number;
  meters?: number;
  laps: number;
}

export type TestRunStatus = "pending" | "needsPick" | "saved" | "dismissed";

/** A test done by one athlete in one session (test_runs, id `${occurrenceId}__${athleteId}`). */
export interface TestRun {
  id: string;
  occurrenceId: string;
  athleteId: string;
  protocolId: string;
  protocolName: string;
  sport: TestSport;
  /** the session's day (YYYY-MM-DD) */
  date: string;
  status: TestRunStatus;
  source?: "watch" | "manual";
  activityId?: string;
  laps?: TestLap[];
  /** lap indexes of each segment */
  picks?: Partial<Record<TestSegment, number[]>>;
  /** manual entry, per segment */
  manual?: Partial<Record<TestSegment, SegmentData>>;
  /** result id → value (W, bpm, seconds, meters; pace in seconds per km, per 100 m in the pool) */
  values?: Record<string, number>;
  /** the results ready to show, first one first (kept with the values) */
  summary?: { name: string; metric: TestMetric; value: number }[];
  /** the zones that were written on the athlete when it was saved */
  zonesUpdated?: ZoneMeasure[];
  intervals?: "updated" | "failed" | "notLinked";
  savedAt?: string;
  updatedAt?: string;
}

/** The test of a session, as the board needs it (SessionOccurrence.test). */
export interface SessionTest {
  protocolId: string;
  name: string;
  /** the athlete's run, in the athlete's view or a personal session */
  run?: Pick<TestRun, "status" | "summary" | "source">;
}

// ---------------------------------------------------------------- the calculation

/** the pace unit of a sport: per 100 m in the pool, per km otherwise */
export const paceUnitMeters = (sport: TestSport) => (sport === "swim" ? 100 : 1000);

/** lower is better (a time, a pace) */
export const lowerIsBetter = (metric?: string) => metric === "time" || metric === "avgPace" || metric === "twoSegPace";

/** The laps of a segment as one: times and distances added, averages weighted by time, the highest max. */
export function segmentOfLaps(laps: TestLap[]): SegmentData {
  const sec = laps.reduce((a, l) => a + (l.sec || 0), 0);
  const meters = laps.reduce((a, l) => a + (l.meters || 0), 0);
  const avg = (k: "avgPower" | "avgHr") => {
    const has = laps.filter((l) => l[k] && l.sec);
    const t = has.reduce((a, l) => a + l.sec, 0);
    return t ? has.reduce((a, l) => a + (l[k] as number) * l.sec, 0) / t : undefined;
  };
  const maxes = laps.map((l) => l.maxHr).filter((x): x is number => !!x);
  return { sec: sec || undefined, meters: meters || undefined, avgPower: avg("avgPower"), avgHr: avg("avgHr"), maxHr: maxes.length ? Math.max(...maxes) : undefined };
}

/** One result from the segments' data; undefined when what it needs is missing. */
export function resultValue(def: TestResultDef, sport: TestSport, seg: Partial<Record<TestSegment, SegmentData>>): number | undefined {
  const s = seg[def.segment];
  const f = (def.factor || 100) / 100;
  const unit = paceUnitMeters(sport);
  let v: number | undefined;
  switch (def.metric) {
    case "avgPower":
      v = s?.avgPower;
      break;
    case "avgHr":
      v = s?.avgHr;
      break;
    case "maxHr":
      v = s?.maxHr;
      break;
    case "time":
      v = s?.sec;
      break;
    case "distance":
      v = s?.meters;
      break;
    case "avgPace":
      v = s?.sec && s.meters ? (s.sec / s.meters) * unit : undefined;
      break;
    case "twoSegPace": {
      const a = seg.A;
      const b = seg.B;
      if (a?.sec && b?.sec && a.meters && b.meters && a.meters !== b.meters && a.sec !== b.sec) v = ((a.sec - b.sec) / (a.meters - b.meters)) * unit;
      break;
    }
  }
  if (v == null || !isFinite(v) || v <= 0) return undefined;
  const out = v * f;
  // watts, beats and meters are whole; times and paces keep a tenth
  return def.metric === "time" || def.metric === "avgPace" || def.metric === "twoSegPace" ? Math.round(out * 10) / 10 : Math.round(out);
}

/** The zones a result gives: each zone's top. Pace: the result's pace at the zone's % of its speed. */
export function zonesOf(def: TestResultDef, value: number): number[] | undefined {
  if (!def.zones?.pcts.length) return undefined;
  return def.zones.pcts.map((p) => (def.zones!.measure === "pace" ? Math.round((value * 100) / p) : Math.round((value * p) / 100)));
}

/** Ready-made zone %s per measure (the coach changes any of them). */
export const ZONE_TEMPLATES: Record<ZoneMeasure, number[]> = {
  power: [55, 75, 90, 105, 120],
  hr: [81, 89, 93, 99, 102],
  pace: [78, 88, 94, 101, 106],
};

/** seconds as m:ss (or h:mm:ss) */
export function clockOf(sec: number): string {
  const total = Math.round(sec);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = String(total % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${s}` : `${m}:${s}`;
}

/** "245W", "164", "4:30/km", "1:37/100", "20:00", "5.00 km" (unit words from the caller, for the language) */
export function formatResult(metric: string | undefined, value: number, sport: string, words: { km: string; m: string } = { km: "km", m: "m" }): string {
  switch (metric) {
    case "avgPower":
      return `${Math.round(value)}W`;
    case "avgHr":
    case "maxHr":
      return String(Math.round(value));
    case "avgPace":
    case "twoSegPace":
      return `${clockOf(value)}/${sport === "swim" ? "100" : words.km}`;
    case "time":
      return clockOf(value);
    case "distance":
      return value >= 1000 ? `${(value / 1000).toFixed(2)} ${words.km}` : `${Math.round(value)} ${words.m}`;
    default:
      return sport === "bike" ? `${Math.round(value)}W` : clockOf(value);
  }
}

/** "m:ss" / "h:mm:ss" / plain seconds → seconds */
export function parseClock(text: string): number | undefined {
  const t = text.trim();
  if (!t) return undefined;
  const parts = t.split(/[:'׳]/).map((x) => Number(x));
  if (parts.some((x) => isNaN(x))) return undefined;
  return parts.reduce((a, x) => a * 60 + x, 0) || undefined;
}
