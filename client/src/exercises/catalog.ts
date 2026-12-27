/**
 * The exercise catalog of the strength editor: ~880 exercises of free-exercise-db (public domain, The Unlicense,
 * https://github.com/yuhonas/free-exercise-db; names in English, slimmed by a script into data/exercises.json),
 * plus the exercises the organisation added (org-settings/exercises). Loaded once, on first use.
 */
import { useCallback, useSyncExternalStore } from "react";
import type { Exercise, Muscle } from "@/shared/types";
import { exercisesApi } from "@/api/orgSettings";
import dataUrl from "@/data/exercises.json?url";

/** a row of data/exercises.json: id, name, equipment, category, level, mechanic, primary, secondary, common, timed */
interface Row {
  id: string;
  n: string;
  e: string;
  c?: string;
  l?: string;
  m?: string;
  p: Muscle[];
  s?: Muscle[];
  k?: 1;
  t?: 1;
}

interface State {
  status: "idle" | "loading" | "ready" | "failed";
  all: Exercise[];
  byId: Map<string, Exercise>;
}

let state: State = { status: "idle", all: [], byId: new Map() };
const listeners = new Set<() => void>();
const set = (all: Exercise[], status: State["status"]) => {
  state = { status, all, byId: new Map(all.map((e) => [e.id, e])) };
  listeners.forEach((l) => l());
};

async function load() {
  if (state.status === "loading" || state.status === "ready") return;
  state = { ...state, status: "loading" };
  try {
    const rows: Row[] = await (await fetch(dataUrl)).json();
    const base: Exercise[] = rows.map((r) => ({
      id: r.id,
      name: r.n,
      equipment: r.e,
      category: r.c,
      level: r.l,
      mechanic: r.m,
      primary: r.p,
      secondary: r.s ?? [],
      common: !!r.k,
      timed: !!r.t,
    }));
    // the organisation's own exercises; the catalog still works without them
    const own = await exercisesApi.all().catch(() => [] as Exercise[]);
    set([...own.map((e) => ({ ...e, custom: true })), ...base], "ready");
  } catch {
    set([], "failed");
  }
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  load();
  return () => listeners.delete(l);
};

/** The catalog: every exercise, a lookup by id, and adding an exercise of the organisation. */
export function useExerciseCatalog() {
  const s = useSyncExternalStore(subscribe, () => state);
  const find = useCallback((id?: string) => (id ? s.byId.get(id) : undefined), [s.byId]);
  return {
    ready: s.status === "ready",
    failed: s.status === "failed",
    all: s.all,
    find,
  };
}

/** the catalog as loaded so far (empty before the first load): for code outside React */
export const getCatalog = (): Exercise[] => state.all;

export async function addCustomExercise(e: Omit<Exercise, "id">): Promise<Exercise> {
  const saved = { ...(await exercisesApi.create(e as Omit<Exercise, "id" | "createdAt">)), custom: true };
  set([saved, ...state.all], state.status === "ready" ? "ready" : state.status);
  return saved;
}

/** Search: every word of the query in the name; common exercises (and the organisation's) first. */
export function searchExercises(all: Exercise[], q: string, muscle?: Muscle | null, equipment?: string | null): Exercise[] {
  const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const hits = all.filter(
    (e) =>
      (!muscle || e.primary.includes(muscle) || e.secondary.includes(muscle)) &&
      (!equipment || e.equipment === equipment) &&
      words.every((w) => e.name.toLowerCase().includes(w))
  );
  const rank = (e: Exercise) =>
    (e.custom ? 0 : e.common ? 1 : 3) +
    (muscle && !e.primary.includes(muscle) ? 4 : 0) +
    (words.length && e.name.toLowerCase().startsWith(words[0]) ? 0 : words.length ? 1 : 0) +
    (e.category === "stretching" ? 2 : 0);
  return hits.sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name));
}
