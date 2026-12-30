// fetch, not axios: only fetch carries the sign-in token and the selected tenant (auth/attachAuth.ts)
import { env } from "@/env/env";
import type { DeviceActivity, WatchLink, WatchStatus, WatchSyncResult } from "@/shared/types";

const BASE = `${env.apiUrl}/watch`;

/** a failed watch request: `code` = NOT_CONFIGURED | NO_ACCESS | NOT_FOUND | PROVIDER | ... */
export class WatchError extends Error {
  code: string;
  constructor(code: string, message: string) {
    super(message);
    this.code = code;
  }
}

async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: body === undefined ? undefined : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!res.ok) {
    const j = await res.json().catch(() => null);
    throw new WatchError(j?.error?.code ?? String(res.status), j?.message ?? res.statusText);
  }
  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

export const getWatchStatus = (athleteId: string) => call<WatchStatus>("GET", `/athletes/${athleteId}`);
export const linkWatch = (athleteId: string, body: { externalId: string; targets?: WatchLink["targets"]; cues?: WatchLink["cues"]; autoSend?: boolean }) =>
  call<WatchLink>("PUT", `/athletes/${athleteId}`, body);
export const updateWatch = (athleteId: string, body: { targets?: WatchLink["targets"]; cues?: WatchLink["cues"]; autoSend?: boolean }) => call<WatchLink>("PATCH", `/athletes/${athleteId}`, body);
export const unlinkWatch = (athleteId: string) => call<void>("DELETE", `/athletes/${athleteId}`);
export const syncWatch = (athleteId: string) => call<WatchSyncResult>("POST", `/athletes/${athleteId}/sync`);
export const getUnplanned = (athleteId: string, start: Date, end: Date) =>
  call<DeviceActivity[]>("GET", `/athletes/${athleteId}/activities?${new URLSearchParams({ start: start.toISOString(), end: end.toISOString() })}`);
export const sendToWatch = (occId: string, athleteId: string) => call<{ ok: true }>("POST", `/sessions/${encodeURIComponent(occId)}/send`, { athleteId });
export const removeFromWatch = (occId: string, athleteId: string) =>
  call<void>("DELETE", `/sessions/${encodeURIComponent(occId)}?${new URLSearchParams({ athleteId })}`);
export const adoptActivity = (id: string) => call<unknown>("POST", `/activities/${encodeURIComponent(id)}/adopt`);
export const ignoreActivity = (id: string) => call<void>("POST", `/activities/${encodeURIComponent(id)}/ignore`);
