// fetch, not axios: only fetch carries the sign-in token and the selected tenant (auth/attachAuth.ts)
import { env } from "@/env/env";
import type { Athlete, SegmentPlan, TestProtocol, TestRun, TestSegment, ZoneMeasure } from "@/shared/types";

const BASE = `${env.apiUrl}/tests`;

async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: body === undefined ? undefined : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!res.ok) {
    const j = await res.json().catch(() => null);
    throw new Error(j?.message ?? res.statusText);
  }
  return (await res.json()) as T;
}

/** one lap the watch records for the workout (the server's lap plan) */
export interface PlannedLap {
  measure?: TestSegment;
  sec?: number;
  meters?: number;
  rest?: boolean;
}

/** the result window of one athlete's test */
export interface RunView {
  run: TestRun;
  protocol: TestProtocol | null;
  plans: Partial<Record<TestSegment, SegmentPlan>>;
  plan: PlannedLap[];
  athlete: Pick<Athlete, "id" | "name" | "zones" | "tests">;
  linked: boolean;
}

/** Fired after a protocol is saved or deleted, so an open list reloads. */
export const TESTS_CHANGED = "gtm:tests-changed";

export const getProtocols = () => call<TestProtocol[]>("GET", "/protocols");
export const createProtocol = (p: Partial<TestProtocol>) => call<TestProtocol>("POST", "/protocols", p);
export const updateProtocol = (id: string, p: Partial<TestProtocol>) => call<TestProtocol>("PUT", `/protocols/${encodeURIComponent(id)}`, p);
export const deleteProtocol = (id: string) => call<{ message: string }>("DELETE", `/protocols/${encodeURIComponent(id)}`);

const occ = (id: string) => encodeURIComponent(id);
export const getTestRun = (occId: string, athleteId: string) => call<RunView>("GET", `/runs/${occ(occId)}?${new URLSearchParams({ athleteId })}`);
export const computeTestRun = (occId: string, body: { athleteId: string; picks?: TestRun["picks"]; manual?: TestRun["manual"] }) =>
  call<RunView>("POST", `/runs/${occ(occId)}/compute`, body);
export const saveTestRun = (occId: string, body: { athleteId: string; values: Record<string, number>; picks?: TestRun["picks"]; manual?: TestRun["manual"]; zones?: ZoneMeasure[] }) =>
  call<RunView>("POST", `/runs/${occ(occId)}/save`, body);
export const dismissTestRun = (occId: string, athleteId: string) => call<{ ok: true }>("POST", `/runs/${occ(occId)}/dismiss`, { athleteId });
