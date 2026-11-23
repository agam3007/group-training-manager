import type { SessionOccurrence } from "@/shared/types";

/**
 * The load engine (doc 18 §11): ONE place that turns sessions into a "load" number. The board's plan bar and the
 * admin board's health layer read it from here, so a different method can replace it without touching them.
 * Today there is one method: duration in hours (a workout's own length, else the slot length). Later methods
 * (duration x RPE, distance by sport, TSS-like...) are added to LOAD_METHODS and chosen per organisation / sport.
 */
export interface LoadMethod {
  id: string;
  /** i18n key of the name shown in the settings (future) */
  labelKey: string;
  /** i18n key of the unit shown next to the number */
  unitKey: string;
  of: (session: Pick<SessionOccurrence, "startTime" | "endTime" | "plannedTraining">) => number;
}

const duration: LoadMethod = {
  id: "duration",
  labelKey: "load.duration",
  unitKey: "plan.h",
  of: (s) => {
    const minutes = s.plannedTraining?.duration || (new Date(s.endTime).getTime() - new Date(s.startTime).getTime()) / 60000;
    return minutes / 60;
  },
};

export const LOAD_METHODS: Record<string, LoadMethod> = { [duration.id]: duration };
export const DEFAULT_LOAD_METHOD = duration.id;

/** the organisation's choice (settings > training); set once at start and when it changes */
let active = DEFAULT_LOAD_METHOD;
export const setActiveLoadMethod = (id: string) => {
  active = LOAD_METHODS[id] ? id : DEFAULT_LOAD_METHOD;
};

export const getLoadMethod = (id: string = active): LoadMethod => LOAD_METHODS[id] ?? duration;

/** Load of the sessions that count (not cancelled) under the chosen method. */
export function totalLoad(sessions: SessionOccurrence[], methodId?: string): number {
  const m = getLoadMethod(methodId);
  return sessions.filter((s) => s.status !== "cancelled").reduce((sum, s) => sum + m.of(s), 0);
}
