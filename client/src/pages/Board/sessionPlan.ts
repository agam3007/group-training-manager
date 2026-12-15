/**
 * The coaching plan of a session: what the session's blocks say (goal, skills, emphasis, success criteria) plus what the
 * coach added herself (`ownPlan`). The stored plan fields hold both, so every other screen (poolside, library) reads
 * them as before; the session window shows the two apart and only the coach's own part is typed.
 */
import type { OwnPlan, TrainingSnapshot, WorkoutBlock } from "@/shared/types";
import { toParts } from "./workoutParts";

export type PlanKey = "goal" | "skills" | "emphasis" | "successCriteria";
export const PLAN_KEYS: PlanKey[] = ["goal", "skills", "emphasis", "successCriteria"];

/** One line the plan takes from a block. */
export interface PlanItem {
  text: string;
  block: string;
}
export type DerivedPlan = Record<PlanKey, PlanItem[]>;

const lines = (v?: string) => (v ?? "").split("\n").map((l) => l.trim()).filter(Boolean);

/**
 * The blocks used by the workouts (every level's), in order, each once. A part knows its block by id; an older part
 * (added before parts kept the id) is matched by name.
 */
export function blocksOf(workouts: (TrainingSnapshot | undefined)[], blocks: WorkoutBlock[]): WorkoutBlock[] {
  const out: WorkoutBlock[] = [];
  for (const w of workouts)
    for (const p of toParts(w?.steps)) {
      const b = p.blockId ? blocks.find((x) => x.id === p.blockId) : p.source === "block" ? blocks.find((x) => x.name === p.name) : undefined;
      if (b && !out.includes(b)) out.push(b);
    }
  return out;
}

export function derivePlan(used: WorkoutBlock[]): DerivedPlan {
  const out: DerivedPlan = { goal: [], skills: [], emphasis: [], successCriteria: [] };
  for (const b of used)
    for (const k of PLAN_KEYS) {
      const items = k === "goal" ? (b.goal?.trim() ? [b.goal.trim()] : []) : lines(b[k]);
      for (const text of items) if (!out[k].some((i) => i.text === text)) out[k].push({ text, block: b.name });
    }
  return out;
}

/** The stored plan fields: the blocks' lines, then the coach's own (a goal from several blocks names each block). */
export function mergedPlan(derived: DerivedPlan, own: OwnPlan): Record<PlanKey, string> {
  const out = {} as Record<PlanKey, string>;
  for (const k of PLAN_KEYS) {
    const many = k === "goal" && derived.goal.length > 1;
    const fromBlocks = derived[k].map((i) => (many ? `${i.block}: ${i.text}` : i.text));
    const mine = lines(own[k]).filter((l) => !fromBlocks.includes(l));
    out[k] = [...fromBlocks, ...mine].join("\n");
  }
  return out;
}

/**
 * The coach's own part of a stored plan. A workout saved before `ownPlan` existed: whatever is not a block's line.
 */
export function ownOf(w: TrainingSnapshot | undefined, derived: DerivedPlan): OwnPlan {
  if (w?.ownPlan) return { ...w.ownPlan };
  const out: OwnPlan = {};
  for (const k of PLAN_KEYS) {
    const known = derived[k].flatMap((i) => [i.text, `${i.block}: ${i.text}`]);
    const mine = lines(w?.[k]).filter((l) => !known.includes(l));
    if (mine.length) out[k] = mine.join("\n");
  }
  return out;
}

/** Lines of a plan (a saved workout's, or one from the editor) that the blocks do not already give: they join the coach's own. */
export function addToOwn(own: OwnPlan, from: Partial<Record<PlanKey, string>>, derived: DerivedPlan): OwnPlan {
  const out: OwnPlan = { ...own };
  for (const k of PLAN_KEYS) {
    const known = [...derived[k].flatMap((i) => [i.text, `${i.block}: ${i.text}`]), ...lines(own[k])];
    const extra = lines(from[k]).filter((l) => !known.includes(l));
    if (extra.length) out[k] = [...lines(own[k]), ...extra].join("\n");
  }
  return out;
}

const sameLevels = (a?: Record<string, string>, b?: Record<string, string>) => {
  const keys = new Set([...Object.keys(a ?? {}), ...Object.keys(b ?? {})]);
  return [...keys].every((k) => (a?.[k] ?? "").trim() === (b?.[k] ?? "").trim());
};
export const samePlan = (a: OwnPlan | undefined, b: OwnPlan | undefined) =>
  PLAN_KEYS.every((k) => (a?.[k] ?? "").trim() === (b?.[k] ?? "").trim()) && sameLevels(a?.levelEmphasis, b?.levelEmphasis);

/** The coach's own plan without empty lines or levels. */
export function cleanOwn(o: OwnPlan): OwnPlan {
  const out: OwnPlan = {};
  for (const k of PLAN_KEYS) if (o[k]?.trim()) out[k] = o[k]!.trim();
  const lv = Object.fromEntries(Object.entries(o.levelEmphasis ?? {}).filter(([, v]) => v.trim()).map(([id, v]) => [id, v.trim()]));
  if (Object.keys(lv).length) out.levelEmphasis = lv;
  return out;
}

// ---- emphases per level: a session split into levels gets a coach's emphasis per level ----

export interface LevelEmphasis {
  /** lines every level's blocks give (shown once, for all levels) */
  all: PlanItem[];
  /** the rest, per level (subgroupId → its blocks' lines) */
  per: Record<string, PlanItem[]>;
}

/** Splits the emphasis lines of each level's blocks into the ones they all share and each level's own. */
export function splitEmphasis(perLevel: Record<string, PlanItem[]>): LevelEmphasis {
  const ids = Object.keys(perLevel);
  const shared = (text: string) => ids.length > 1 && ids.every((id) => perLevel[id].some((i) => i.text === text));
  const all: PlanItem[] = [];
  for (const id of ids) for (const i of perLevel[id]) if (shared(i.text) && !all.some((x) => x.text === i.text)) all.push(i);
  return { all, per: Object.fromEntries(ids.map((id) => [id, perLevel[id].filter((i) => !shared(i.text))])) };
}

/** The stored `emphasis` of a session with levels: the lines for everyone, then "level: line" for each level. */
export function emphasisText(levels: { id: string; name: string }[], split: LevelEmphasis, own: OwnPlan): string {
  const uniq = (l: string[]) => l.filter((x, i) => l.indexOf(x) === i);
  const all = uniq([...split.all.map((i) => i.text), ...lines(own.emphasis)]);
  const per = levels.flatMap((c) => uniq([...(split.per[c.id] ?? []).map((i) => i.text), ...lines(own.levelEmphasis?.[c.id])]).map((l) => `${c.name}: ${l}`));
  return [...all, ...per].join("\n");
}
