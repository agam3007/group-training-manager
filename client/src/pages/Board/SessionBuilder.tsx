import { useEffect, useMemo, useRef, useState } from "react";
import { GripVertical, MapPin, Pencil, PenLine, Users, X } from "lucide-react";
import type { Division, Facility, Group, OwnPlan, ScaleBy, SessionOccurrence, SessionSplit, Subgroup, TestProtocol, Training, TrainingSnapshot, TrainingType, WorkoutBlock } from "@/shared/types";
import { removeLevelVariant, removeSessionWorkout, saveLevelVariant, saveSessionSplit, setSessionWorkout } from "@/api/sessions";
import { updateGroup } from "@/api/group";
import { facilitiesApi } from "@/api/orgSettings";
import { getStaffList } from "@/api/staff";
import { createWorkoutBlock } from "@/api/workoutBlock";
import { applyKind, BLOCKS_CHANGED, copyBlockSteps } from "@/components/calendar/components/trainingPopup/components/blockTools/BlockTools";
import { useLang } from "@/i18n/LanguageContext";
import { KindTag, SessionLibrary, useWorkoutBlocks } from "./BlocksPanel";
import { addToOwn, blocksOf, cleanOwn, derivePlan, emphasisText, mergedPlan, ownOf, PLAN_KEYS, samePlan, splitEmphasis, type DerivedPlan, type PlanKey } from "./sessionPlan";
import LevelsDialog from "./LevelsDialog";
import WhoComesDialog from "./AttendToday";
import CoachPicker, { type StaffOption } from "./CoachPicker";
import { divisionsFor, laneLabel, lanesOf, subgroupOf, SUBGROUP_COLORS } from "./splitUtils";
import { comesTo } from "@/components/groups/AttendDays/attendDays";
import StrengthTable from "@/exercises/StrengthTable";
import { isExerciseList } from "@/exercises/strengthText";
import { fromParts, insertPart, isMultiSport, partFromBlock, partFromText, partsStats, partText, rewritePart, scalePart, statsText, stepStats, toParts, withParts, type WorkoutPart } from "./workoutParts";

type W = TrainingSnapshot | undefined;

/** One column of the builder: a level (sub-group) of the split, or the whole group when there is no split. */
interface Col {
  id: string;
  sub?: Subgroup;
  /** a lane of a level split per lane (not its first lane: that one is the level's own column) */
  lane?: number;
  /** the level is split per lane: this column is one of its lanes */
  perLane?: boolean;
  name: string;
  color: string;
  /** the lanes this column is drawn over */
  lanes: number[];
  /** all the lanes of its level */
  subLanes: number[];
  laneOverride: boolean;
  people: number;
}

interface Props {
  occ: SessionOccurrence;
  group?: Group;
  /** the group's current members (athlete ids) */
  members: string[];
  /** the week's sessions on the board (a one-time move of an athlete to another session of the week) */
  weekSessions?: SessionOccurrence[];
  nameOf: (athleteId: string) => string;
  /** saved workouts (library) */
  trainings: Training[];
  /** reload the board's sessions (the window stays open) */
  onReload: () => void;
  /** reload the groups (a lane change was made permanent) */
  onGroupChanged: () => void;
  /** open the full editor on a column's workout; `save` puts the result back in that column */
  onOpenEditor: (training: Training, save: (tr: Training) => Promise<void>) => void;
  /** shown under the notes (folds, actions) */
  children?: React.ReactNode;
}

const BASE = "base";
const PLAN_LABEL: Record<PlanKey, string> = { goal: "coach.goal", skills: "coach.skills", emphasis: "coach.emphasis", successCriteria: "coach.success" };
/** two workouts are "the same" when their steps are */
const sig = (w: W) => JSON.stringify(w?.steps ?? []);

/**
 * The session window's workout builder. With a split (levels) each level is a column, drawn as pool lanes for a swim
 * session; without one there is a single column for the whole group. The library sits on the side: a click adds a
 * block to the chosen column, a drag drops it on any column. Every change is saved right away.
 *
 * Storage (no model change): the first column is the session's base workout; every other column is a level variant,
 * "inherit" when it equals the base and "replaced" (its own workout) otherwise. Athletes with no level do the base.
 */
export default function SessionBuilder({ occ, group, members: allMembers, weekSessions, nameOf: athleteName, trainings, onReload, onGroupChanged, onOpenEditor, children }: Props) {
  const { t } = useLang();
  const sport: TrainingType = (occ.plannedTraining?.type ?? occ.sports?.[0] ?? "swim") as TrainingType;
  const label = (p: WorkoutPart) => p.name || t(`blk.kind.${p.kind}`);

  // ---- the split of this session ----
  const divisions = useMemo(() => divisionsFor(group?.divisions, occ.plannedTraining, occ.sports), [group, occ.plannedTraining, occ.sports]);
  const [divId, setDivId] = useState("");
  const division: Division | undefined = divisions.find((d) => d.id === divId) ?? divisions[0];
  const [split, setSplitState] = useState<SessionSplit | undefined>(occ.split);
  const splitRef = useRef(split);
  const setSplit = (s: SessionSplit | undefined) => {
    splitRef.current = s;
    setSplitState(s);
  };
  const pending = useRef(0);
  useEffect(() => {
    if (pending.current === 0) setSplit(occ.split);
  }, [occ.split]);
  const variantOf = (subId: string, s = split) => (division ? s?.variants.find((v) => v.divisionId === division.id && v.subgroupId === subId && !v.lane) : undefined);
  const laneVariantOf = (subId: string, lane: number, s = split) =>
    division ? s?.variants.find((v) => v.divisionId === division.id && v.subgroupId === subId && v.lane === lane) : undefined;

  const [facilities, setFacilities] = useState<Facility[]>([]);
  useEffect(() => {
    if (!group) return;
    facilitiesApi.all().then(setFacilities).catch(() => setFacilities([]));
  }, [group]);
  const swim = sport === "swim";
  // the group's facility is its pool: it is where a swim session is unless said otherwise, not a run or a ride
  const groupFacility = facilities.find((f) => f.id === group?.facilityId);
  const defaultFacilityId = group?.facilityId && (swim || (groupFacility && groupFacility.kind !== "pool")) ? group.facilityId : "";
  const facilityId = split?.facilityId ?? defaultFacilityId;
  // a place typed for this session wins over the pool (it is not one of the facilities)
  const place = split?.place ?? "";
  const facility = place ? undefined : facilities.find((f) => f.id === facilityId);

  // the athletes expected today: some come only on some days (a one-time change of the session wins)
  const members = allMembers.filter((id) => comesTo(group, split, id, occ));
  const away = allMembers.length - members.length;

  // one column without levels: the whole group, or the athlete of a personal session (no group, no head count)
  const baseName = occ.personal ? occ.athleteName || t("board.personalSession") : t("sb.wholeGroup");
  const cols: Col[] = division
    ? division.subgroups.flatMap((s, i) => {
        const lanes = lanesOf(s, split);
        const head: Col = {
          id: s.id,
          sub: s,
          name: s.name,
          color: s.color ?? SUBGROUP_COLORS[i % SUBGROUP_COLORS.length],
          lanes,
          subLanes: lanes,
          laneOverride: !!split?.lanes?.[s.id],
          people: members.filter((id) => subgroupOf(division, split, id)?.id === s.id).length,
        };
        // a workout per lane: the level's first lane keeps the level's column, every other lane gets its own
        if (!swim || lanes.length < 2 || !split?.perLane?.includes(s.id)) return [head];
        const laneName = (n: number) => `${s.name} · ${t("sb.lane")} ${n}`;
        return lanes.map((n, k): Col => (k === 0 ? { ...head, lanes: [n], perLane: true, name: laneName(n) } : { ...head, id: `${s.id}@${n}`, lane: n, lanes: [n], perLane: true, name: laneName(n), people: 0 }));
      })
    : [{ id: BASE, name: baseName, color: occ.groupColor || "#2563EB", lanes: [], subLanes: [], laneOverride: false, people: members.length }];
  const unassigned = division ? members.filter((id) => !subgroupOf(division, split, id)).length : 0;

  // ---- what each column does (local copy so a change shows at once) ----
  const derive = (): Record<string, W> => {
    const base = occ.plannedTraining;
    if (!division) return { [BASE]: base };
    const levelWork = (subId: string) => {
      const v = variantOf(subId);
      return v?.mode === "replaced" ? v.training : base;
    };
    return Object.fromEntries(
      cols.map((c) => {
        if (!c.lane || !c.sub) return [c.id, levelWork(c.id)];
        const lv = laneVariantOf(c.sub.id, c.lane);
        return [c.id, lv?.mode === "replaced" ? lv.training : levelWork(c.sub.id)];
      })
    );
  };
  const [work, setWork] = useState<Record<string, W>>(derive);
  const workRef = useRef(work);
  workRef.current = work;
  useEffect(() => {
    if (pending.current === 0) setWork(derive());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [occ.plannedTraining, split, division?.id]);

  // the session notes live on the workouts (athletes see them); a level's own note lives on its variant
  const [notes, setNotes] = useState(occ.plannedTraining?.notes ?? "");
  const notesFocused = useRef(false);
  useEffect(() => {
    if (!notesFocused.current) setNotes(occ.plannedTraining?.notes ?? "");
  }, [occ.plannedTraining?.notes]);

  const savedBase = useRef<W>(occ.plannedTraining);
  useEffect(() => {
    if (pending.current === 0) savedBase.current = occ.plannedTraining;
  }, [occ.plannedTraining]);

  // ---- the coaching plan: the blocks' lines + the coach's own (see sessionPlan.ts) ----
  const { blocks: allBlocks, loaded: blocksLoaded } = useWorkoutBlocks();
  const blocksRef = useRef(allBlocks);
  blocksRef.current = allBlocks;
  // a block's estimated time counts in the workout's total (a part added before parts kept it finds its block)
  const blockMin = (p: WorkoutPart) => {
    if (p.minutes) return undefined;
    const b = p.blockId ? blocksRef.current.find((x) => x.id === p.blockId) : p.source === "block" ? blocksRef.current.find((x) => x.name === p.name) : undefined;
    return b?.duration || undefined;
  };
  const statsOf = (parts: WorkoutPart[]) => statsText(partsStats(parts, blockMin), t("tp.km"), t("plan.min"));
  const stats = (w: W) => statsOf(toParts(w?.steps));
  const derivedFor = (w: Record<string, W>): DerivedPlan => derivePlan(blocksOf(Object.values(w), blocksRef.current));
  const [own, setOwnState] = useState<OwnPlan>({});
  const ownRef = useRef<OwnPlan>({});
  const setOwn = (o: OwnPlan) => {
    ownRef.current = o;
    setOwnState(o);
  };
  const ownFocused = useRef(false);
  useEffect(() => {
    // the own part of a plan saved before it was kept apart needs the blocks to tell them apart
    if (!blocksLoaded || ownFocused.current || pending.current > 0) return;
    setOwn(ownOf(occ.plannedTraining, derivedFor(derive())));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [blocksLoaded, occ.plannedTraining]);

  type Extras = { notes: string; ownPlan: OwnPlan } & Record<PlanKey, string>;
  /** with levels, each level's emphases: its blocks' lines (the ones every level shares go to all) */
  const emphasisFor = (w: Record<string, W>) =>
    splitEmphasis(Object.fromEntries(cols.map((c) => [c.id, derivePlan(blocksOf([w[c.id]], blocksRef.current)).emphasis])));
  /** what every workout of the session carries: the notes and the plan */
  const extrasFor = (w: Record<string, W>, n = notes, o = ownRef.current): Extras => {
    const clean = cleanOwn(o);
    const plan = mergedPlan(derivedFor(w), clean);
    if (division) plan.emphasis = emphasisText(cols, emphasisFor(w), clean);
    return { notes: n, ...plan, ownPlan: clean };
  };
  const extrasDiffer = (tr: W, ex: Extras) =>
    (tr?.notes ?? "") !== ex.notes || PLAN_KEYS.some((k) => (tr?.[k] ?? "") !== ex[k]) || !samePlan(tr?.ownPlan, ex.ownPlan);
  const hasExtras = (ex: Extras) => !!ex.notes || PLAN_KEYS.some((k) => ex[k]);

  const blank = (): Training => ({ id: crypto.randomUUID(), title: "", description: "", type: sport, equipment: [], steps: [], notes: "", creationDate: new Date() }) as Training;

  // ---- saving: one at a time, in order ----
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const [planOpen, setPlanOpen] = useState(() => localStorage.getItem("sb_plan_open") !== "0");
  const togglePlan = () => setPlanOpen((o) => { localStorage.setItem("sb_plan_open", o ? "0" : "1"); return !o; });
  const [error, setError] = useState(false);
  const enqueue = (job: () => Promise<void>, rollback?: () => void) => {
    pending.current++;
    setError(false);
    const run = queue.current.then(job).catch(() => {
      rollback?.();
      setError(true);
    });
    queue.current = run.finally(() => {
      pending.current--;
      onReload();
    });
    return run;
  };

  /** Writes the columns to the server: the first column is the base, the others are variants of it. */
  const persist = async (next: Record<string, W>, changed: Set<string>, ex: Extras) => {
    const withNotes = (w: W): Training => ({ ...((w as Training) ?? blank()), ...ex });
    const notesChanged = extrasDiffer(savedBase.current, ex);
    const writeBase = async (b: W) => {
      if (b || hasExtras(ex)) {
        const tr = withNotes(b);
        await setSessionWorkout(occ.id, tr);
        savedBase.current = tr;
      } else if (savedBase.current) {
        await removeSessionWorkout(occ.id);
        savedBase.current = undefined;
      }
    };
    if (!division) return writeBase(next[BASE]);
    let cur = splitRef.current;
    const step = async (p: Promise<SessionSplit>) => {
      cur = await p;
    };
    const first = cols[0].id;
    const v0 = variantOf(first, cur);
    // an old "own workout" on the first level becomes the base
    if (v0?.mode === "replaced") changed.add(first);
    const baseDirty = changed.has(first) || notesChanged;
    const baseSig = sig(next[first]);

    for (const c of cols.slice(1)) {
      if (c.lane && c.sub) {
        // a lane of a level split per lane: its own workout, unless it does the level's
        const lv = laneVariantOf(c.sub.id, c.lane, cur);
        const want = next[c.id];
        if (sig(want) === sig(next[c.sub.id])) {
          if (lv) await step(removeLevelVariant(occ.id, division.id, c.sub.id, c.lane));
        } else if (lv?.mode !== "replaced" || sig(lv.training) !== sig(want) || lv.training?.title !== want?.title || extrasDiffer(lv.training, ex)) {
          await step(saveLevelVariant(occ.id, division.id, c.sub.id, { mode: "replaced", lane: c.lane, training: withNotes(want) }));
        }
        continue;
      }
      const v = variantOf(c.id, cur);
      // "base at x %" keeps following the base unless the coach changed this level
      if (v?.mode === "scaled" && !changed.has(c.id)) continue;
      const want = next[c.id];
      const note = v?.note;
      if (sig(want) === baseSig) {
        if (v && v.mode !== "inherit") await step(note ? saveLevelVariant(occ.id, division.id, c.id, { mode: "inherit", note }) : removeLevelVariant(occ.id, division.id, c.id));
      } else if (v?.mode !== "replaced" || sig(v.training) !== sig(want) || v.training?.title !== want?.title || extrasDiffer(v.training, ex)) {
        await step(saveLevelVariant(occ.id, division.id, c.id, { mode: "replaced", training: withNotes(want), note }));
      }
    }
    if (baseDirty) {
      if (v0 && v0.mode !== "inherit") await step(v0.note ? saveLevelVariant(occ.id, division.id, first, { mode: "inherit", note: v0.note }) : removeLevelVariant(occ.id, division.id, first));
      await writeBase(next[first]);
    }
    setSplit(cur);
  };

  // ---- undo for the big moves (saved workout, copy, apply to all) ----
  const [toast, setToast] = useState<{ text: string; prev: Record<string, W> } | null>(null);
  useEffect(() => {
    if (!toast) return;
    const id = setTimeout(() => setToast(null), 7000);
    return () => clearTimeout(id);
  }, [toast]);

  const apply = (changes: Record<string, W>, undoText?: string) => {
    const prev = workRef.current;
    const next = { ...prev, ...changes };
    setWork(next);
    workRef.current = next;
    const ex = extrasFor(next);
    return enqueue(
      async () => {
        await persist(next, new Set(Object.keys(changes)), ex);
        if (undoText) setToast({ text: undoText, prev });
      },
      () => setWork(prev)
    );
  };
  const saveNotes = () => {
    notesFocused.current = false;
    const ex = extrasFor(workRef.current);
    if (!extrasDiffer(savedBase.current, ex)) return;
    enqueue(() => persist(workRef.current, new Set(), ex));
  };
  const saveOwn = () => {
    ownFocused.current = false;
    saveNotes();
  };
  const setOwnField = (k: PlanKey, v: string) => setOwn({ ...ownRef.current, [k]: v });
  const setLevelOwn = (cid: string, v: string) => setOwn({ ...ownRef.current, levelEmphasis: { ...ownRef.current.levelEmphasis, [cid]: v } });

  // ---- the chosen column (library clicks go there) ----
  const [active, setActive] = useState(cols[0].id);
  const activeCol = cols.find((c) => c.id === active) ?? cols[0];

  /** new parts for a column; with nothing left the column has no workout */
  const setParts = (cid: string, next: WorkoutPart[], extra?: (tr: Training) => Training) => {
    const w = workRef.current[cid];
    // the plan and notes belong to the session, not to a column: an empty column has no workout
    if (!next.length) return apply({ [cid]: undefined });
    // parts keep their block's time, and the workout's time is the total of its parts
    const timed = next.map((p) => (p.minutes || !blockMin(p) ? p : { ...p, minutes: blockMin(p) }));
    let tr = withParts((w as Training) ?? blank(), toParts(w?.steps), timed, label);
    const total = partsStats(timed).minutes;
    if (total > 0) tr = { ...tr, duration: total };
    if (extra) tr = extra(tr);
    // a test whose measured steps were all removed is a workout again
    if (tr.test && !tr.steps.some((s) => s.measure)) {
      const rest = { ...tr };
      delete rest.test;
      tr = rest;
    }
    return apply({ [cid]: tr });
  };
  const partsOf = (cid: string) => toParts(workRef.current[cid]?.steps);
  const nameOf = (c: Col) => (division ? c.name : baseName);

  const addBlock = (cid: string, b: WorkoutBlock) => {
    setActive(cid);
    // the block's plan comes along by itself (the plan is read from the session's blocks)
    setParts(cid, insertPart(partsOf(cid), partFromBlock(b)));
  };
  /** a test protocol: its parts join the column (warm-up on top, cool-down at the end) and the workout becomes a test */
  const addTest = (cid: string, p: TestProtocol) => {
    setActive(cid);
    const wasEmpty = !workRef.current[cid]?.steps?.length;
    // the protocol's library blocks stay blocks (their name, their plan); its own steps are a written part named after it
    const testParts = toParts(copyBlockSteps(p.steps)).map((part) =>
      part.source === "block" ? { ...part, id: crypto.randomUUID() } : { ...part, id: crypto.randomUUID(), name: part.name || p.name, source: "written" as const, blockId: undefined }
    );
    // an empty column takes the protocol in its own order; otherwise each part goes where its kind goes
    let next = wasEmpty ? testParts : partsOf(cid);
    if (!wasEmpty) for (const part of testParts) next = insertPart(next, part);
    setParts(cid, next, (tr) => ({ ...tr, test: { protocolId: p.id, name: p.name }, title: wasEmpty ? p.name : tr.title }));
  };
  const placeSaved = (cid: string, tr: Training) => {
    setActive(cid);
    const c = cols.find((x) => x.id === cid);
    // the saved workout's own plan lines join the coach's own
    setOwn(addToOwn(ownRef.current, tr, derivedFor({ ...workRef.current, [cid]: tr })));
    // a saved workout of one part keeps its time when blocks join it
    const own = toParts(tr.steps);
    const steps = tr.duration && own.length === 1 && !own[0].minutes && !stepStats(own[0].steps).minutes ? fromParts([{ ...own[0], minutes: tr.duration }]) : tr.steps;
    apply({ [cid]: { ...tr, steps, notes: notes || tr.notes } }, t("sb.savedPlaced").replace("{w}", tr.title || t("board.untitled")).replace("{c}", c ? nameOf(c) : ""));
  };
  const copyFrom = (cid: string, from: string) => {
    const a = cols.find((c) => c.id === cid);
    const b = cols.find((c) => c.id === from);
    apply({ [cid]: workRef.current[from] }, t("sb.copied").replace("{a}", a?.name ?? "").replace("{b}", b?.name ?? ""));
  };
  const applyAll = (cid: string) => {
    const src = cols.find((c) => c.id === cid);
    apply(Object.fromEntries(cols.map((c) => [c.id, workRef.current[cid]])), t("sb.appliedAll").replace("{c}", src?.name ?? ""));
  };

  // ---- lanes ----
  const [lanePop, setLanePop] = useState<string | null>(null);
  const laneCount = facility?.laneCount ?? 0;
  const runSplit = (p: () => Promise<SessionSplit>) =>
    enqueue(async () => {
      setSplit(await p());
    });
  const toggleLane = (c: Col, n: number) => {
    const next = c.subLanes.includes(n) ? c.subLanes.filter((l) => l !== n) : [...c.subLanes, n].sort((a, b) => a - b);
    const lanes = { ...(splitRef.current?.lanes ?? {}) };
    if (next.join() === (c.sub?.lanes ?? []).join()) delete lanes[c.id];
    else lanes[c.id] = next;
    runSplit(() => saveSessionSplit(occ.id, { lanes }));
  };
  const lanesBack = (c: Col) => {
    const lanes = { ...(splitRef.current?.lanes ?? {}) };
    delete lanes[c.id];
    runSplit(() => saveSessionSplit(occ.id, { lanes }));
  };
  const lanesPermanent = (c: Col) => {
    if (!group || !division) return;
    enqueue(async () => {
      const divs = (group.divisions ?? []).map((d) =>
        d.id === division.id ? { ...d, subgroups: d.subgroups.map((s) => (s.id === c.id ? { ...s, lanes: c.subLanes } : s)) } : d
      );
      const saved = await updateGroup(group.id, { divisions: divs });
      if (!saved?.id) throw new Error("save failed");
      const lanes = { ...(splitRef.current?.lanes ?? {}) };
      delete lanes[c.id];
      setSplit(await saveSessionSplit(occ.id, { lanes }));
      onGroupChanged();
    });
  };
  // ---- a workout per lane of a level (or one for the whole level again) ----
  const [mergeAsk, setMergeAsk] = useState<string | null>(null);
  const splitLanes = (c: Col) => {
    if (!c.sub) return;
    const ids = c.subLanes.slice(1).map((n) => `${c.id}@${n}`);
    // every lane starts with the level's workout
    const next = { ...workRef.current, ...Object.fromEntries(ids.map((id) => [id, workRef.current[c.id]])) };
    setWork(next);
    workRef.current = next;
    runSplit(() => saveSessionSplit(occ.id, { perLane: [...(splitRef.current?.perLane ?? []), c.id] }));
  };
  const mergeLanes = (c: Col) => {
    if (!division || !c.sub) return;
    const subId = c.sub.id;
    setMergeAsk(null);
    enqueue(async () => {
      let cur = splitRef.current;
      for (const v of cur?.variants.filter((x) => x.divisionId === division.id && x.subgroupId === subId && x.lane) ?? []) cur = await removeLevelVariant(occ.id, division.id, subId, v.lane);
      setSplit(await saveSessionSplit(occ.id, { perLane: (cur?.perLane ?? []).filter((id) => id !== subId) }));
    });
  };

  // ---- where the session takes place: one of the facilities, or a place typed for this session ----
  const [locOpen, setLocOpen] = useState(false);
  const [placeDraft, setPlaceDraft] = useState("");
  const locRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!locOpen) return;
    const onDown = (e: MouseEvent) => {
      if (locRef.current && !locRef.current.contains(e.target as Node)) setLocOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [locOpen]);
  const locOverride = !!split?.place || (!!split?.facilityId && split.facilityId !== defaultFacilityId);
  const pickFacility = (id: string) => {
    setLocOpen(false);
    runSplit(() => saveSessionSplit(occ.id, { facilityId: id === defaultFacilityId ? null : id, place: null }));
  };
  const savePlace = () => {
    const text = placeDraft.trim();
    if (!text || text === place) return;
    setLocOpen(false);
    runSplit(() => saveSessionSplit(occ.id, { facilityId: null, place: text }));
  };
  const locationBack = () => {
    setLocOpen(false);
    runSplit(() => saveSessionSplit(occ.id, { facilityId: null, place: null }));
  };
  const locationPermanent = () => {
    if (!group || !split?.facilityId) return;
    const id = split.facilityId;
    setLocOpen(false);
    enqueue(async () => {
      const saved = await updateGroup(group.id, { facilityId: id });
      if (!saved?.id) throw new Error("save failed");
      setSplit(await saveSessionSplit(occ.id, { facilityId: null }));
      onGroupChanged();
    });
  };

  // ---- who coaches: the session and each level; a pick here is a substitute for this session only ----
  const [staff, setStaff] = useState<StaffOption[]>([]);
  useEffect(() => {
    getStaffList()
      .then((list) => setStaff(list.filter((x) => x.active !== false).map((x) => ({ id: x.id, name: x.name })).sort((a, b) => a.name.localeCompare(b.name))))
      .catch(() => setStaff([]));
  }, []);
  const sessionCoach: StaffOption | undefined = (() => {
    const real = (occ.staff ?? []).filter((x) => !x.substitute);
    const main = real.find((x) => x.role === "responsible") ?? real.find((x) => x.role === "instructor");
    if (main) return { id: main.id, name: main.name };
    // the substitute took the main coach's place in the list: find who that was
    const replaced = occ.staff?.find((x) => x.substitute)?.replaces;
    const byName = replaced ? staff.find((x) => x.name === replaced) : undefined;
    if (byName) return byName;
    return group?.coachId && group.coach ? { id: group.coachId, name: group.coach } : undefined;
  })();
  const setSessionCoach = (id: string | null) => runSplit(() => saveSessionSplit(occ.id, { coachId: id }));
  const setLevelCoach = (subId: string, id: string | null) => {
    const next = { ...(splitRef.current?.levelCoaches ?? {}) };
    if (id) next[subId] = id;
    else delete next[subId];
    runSplit(() => saveSessionSplit(occ.id, { levelCoaches: next }));
  };

  // ---- who is in which level (a small window) ----
  const [levelsFor, setLevelsFor] = useState<string | null>(null);
  // a group without levels: who comes today (athletes who come only on some days)
  const [whoOpen, setWhoOpen] = useState(false);

  // ---- a level's own note ----
  const [noteOpen, setNoteOpen] = useState<Record<string, boolean>>({});
  const [noteDraft, setNoteDraft] = useState<Record<string, string>>({});
  const saveLevelNote = (c: Col) => {
    if (!division) return;
    const v = variantOf(c.id);
    const note = (noteDraft[c.id] ?? v?.note ?? "").trim();
    if (note === (v?.note ?? "")) return;
    enqueue(async () => {
      const mode = v?.mode ?? "inherit";
      if (!note && mode === "inherit") setSplit(await removeLevelVariant(occ.id, division.id, c.id));
      else setSplit(await saveLevelVariant(occ.id, division.id, c.id, { mode, scale: v?.scale, note: note || undefined, training: mode === "replaced" ? (v?.training as Training) : undefined }));
    });
  };

  // ---- editing parts ----
  const [open, setOpen] = useState<{ col: string; id: string } | null>(null);
  const [draft, setDraft] = useState("");
  const commitDraft = (cid: string, p: WorkoutPart) => {
    if (draft.trim() === partText(p).trim()) return;
    const parts = partsOf(cid);
    if (!draft.trim()) return setParts(cid, parts.filter((x) => x.id !== p.id));
    setParts(cid, parts.map((x) => (x.id === p.id ? rewritePart(p, draft, sport) : x)));
  };
  // ---- a part at x % of its amounts (beginners do half the warm-up) ----
  const SCALES = [50, 75, 100];
  const [pctDraft, setPctDraft] = useState("");
  const [scaleBy, setScaleBy] = useState<ScaleBy>("distance");
  /** distances or repeats: a part already at x % is redone the other way */
  const pickScaleBy = (cid: string, p: WorkoutPart, by: ScaleBy) => {
    setScaleBy(by);
    if (p.scale && p.scale !== 100) scaleTo(cid, p, p.scale, by);
  };
  const scaleTo = (cid: string, p: WorkoutPart, pct: number, by: ScaleBy = scaleBy) => {
    if (!pct || pct < 10 || pct > 200 || (pct === (p.scale ?? 100) && by === (p.scaleBy ?? "distance"))) return;
    const scaled = scalePart(p, pct, sport, facility?.length ?? 25, by);
    setDraft(partText(scaled));
    setPctDraft("");
    setParts(cid, partsOf(cid).map((x) => (x.id === p.id ? scaled : x)));
  };

  const saveAsBlock = async (cid: string, p: WorkoutPart) => {
    try {
      const saved = await createWorkoutBlock({ name: p.name || label(p), kind: p.kind, sport, steps: applyKind(copyBlockSteps(p.steps), p.kind) });
      window.dispatchEvent(new Event(BLOCKS_CHANGED));
      setParts(cid, partsOf(cid).map((x) => (x.id === p.id ? { ...x, source: "block" as const, blockId: saved.id } : x)));
    } catch {
      setError(true);
    }
  };

  // ---- writing a part ----
  const [writing, setWriting] = useState<string | null>(null);
  const [text, setText] = useState("");
  const [alsoBlock, setAlsoBlock] = useState(false);
  const addWritten = async (cid: string) => {
    const p = partFromText(text, sport);
    if (!p) return;
    if (alsoBlock) {
      try {
        const saved = await createWorkoutBlock({ name: p.name || label(p), kind: p.kind, sport, steps: applyKind(copyBlockSteps(p.steps), p.kind) });
        window.dispatchEvent(new Event(BLOCKS_CHANGED));
        p.source = "block";
        p.blockId = saved.id;
      } catch {
        setError(true);
        return;
      }
    }
    setWriting(null);
    setText("");
    setAlsoBlock(false);
    setParts(cid, insertPart(partsOf(cid), p));
  };

  // ---- drag: blocks / saved workouts from the library, parts between and inside columns ----
  const dragPart = useRef<{ col: string; idx: number } | null>(null);
  const [over, setOver] = useState<{ col: string; idx: number } | null>(null);
  const accepts = (e: React.DragEvent) => !!dragPart.current || e.dataTransfer.types.includes("blockid") || e.dataTransfer.types.includes("trainingid");
  const dropOn = (e: React.DragEvent, cid: string, at?: number) => {
    e.preventDefault();
    e.stopPropagation();
    setOver(null);
    const from = dragPart.current;
    dragPart.current = null;
    try {
      if (e.dataTransfer.types.includes("blockid")) return addBlock(cid, JSON.parse(e.dataTransfer.getData("block")) as WorkoutBlock);
      if (e.dataTransfer.types.includes("trainingid")) return placeSaved(cid, JSON.parse(e.dataTransfer.getData("training")) as Training);
    } catch {
      setError(true);
      return;
    }
    if (!from) return;
    const parts = partsOf(cid);
    if (from.col === cid) {
      const to = at ?? parts.length - 1;
      if (to === from.idx) return;
      const next = [...parts];
      const [moved] = next.splice(from.idx, 1);
      next.splice(to, 0, moved);
      setParts(cid, next);
    } else {
      // a part dragged to another level = a copy there
      const src = partsOf(from.col)[from.idx];
      if (!src) return;
      const copy = { ...src, id: crypto.randomUUID() };
      setParts(cid, at === undefined ? insertPart(parts, copy) : [...parts.slice(0, at), copy, ...parts.slice(at)]);
    }
    setActive(cid);
  };

  // ---- drawing: columns in lane order, free lanes between them ----
  type Item = { pos: number; col?: Col; free?: number };
  const items: Item[] = (() => {
    if (!swim || !division || !laneCount) return cols.map((c, i) => ({ pos: i, col: c }));
    const used = new Set(cols.flatMap((c) => c.lanes));
    const list: Item[] = cols.map((c) => ({ pos: c.lanes.length ? Math.min(...c.lanes) : 1000, col: c }));
    for (let n = 1; n <= laneCount; n++) if (!used.has(n)) list.push({ pos: n, free: n });
    return list.sort((a, b) => a.pos - b.pos);
  })();

  const sameAs = (c: Col) => {
    const s = sig(work[c.id]);
    if (!work[c.id]?.steps?.length) return null;
    return cols.find((o) => o.id !== c.id && sig(work[o.id]) === s) ?? null;
  };

  const column = (c: Col, idx: number) => {
    const w = work[c.id];
    const parts = toParts(w?.steps);
    const readOnly = isMultiSport(w?.steps);
    const v = variantOf(c.id);
    const same = division ? sameAs(c) : null;
    const isActive = active === c.id;
    const others = cols.filter((o) => o.id !== c.id);
    const levelNote = noteDraft[c.id] ?? v?.note ?? "";
    return (
      <div
        key={c.id}
        className={`sb-col${isActive && division ? " on" : ""}${over?.col === c.id && over.idx === -1 ? " over" : ""}`}
        style={{ ["--c" as string]: c.color, ["--w" as string]: Math.max(1, c.lanes.length) }}
        onClick={() => setActive(c.id)}
        onDragOver={(e) => {
          if (!accepts(e)) return;
          e.preventDefault();
          if (over?.col !== c.id || over.idx !== -1) setOver({ col: c.id, idx: -1 });
        }}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node)) setOver((o) => (o?.col === c.id ? null : o));
        }}
        onDrop={(e) => dropOn(e, c.id)}
      >
        <div className="sb-col-h">
          <div className="sb-r1">
            <b>{nameOf(c)}</b>
            {division && !c.lane ? (
              <button
                className="sb-people"
                title={t("lv.open")}
                onClick={(e) => {
                  e.stopPropagation();
                  setLevelsFor(c.id);
                }}
              >
                <Users size={11} /> {c.people} {t("sb.athletes")}
              </button>
            ) : c.lane ? (
              <small>{t("sb.laneOf").replace("{c}", c.sub?.name ?? "")}</small>
            ) : group && allMembers.length > 0 ? (
              <button
                className="sb-people"
                title={t("ad.whoTitle")}
                onClick={(e) => {
                  e.stopPropagation();
                  setWhoOpen(true);
                }}
              >
                <Users size={11} /> {c.people} {t("sb.athletes")}
                {away > 0 && <em className="sb-away">{t("ad.awayCount").replace("{n}", String(away))}</em>}
              </button>
            ) : occ.personal ? null : (
              <small>
                {c.people} {t("sb.athletes")}
              </small>
            )}
            {idx === 0 && unassigned > 0 && <small title={t("sb.unassignedHint")}>+{unassigned} {t("sb.noLevel")}</small>}
            {division && c.sub && !c.lane && (
              <CoachPicker
                small
                what={c.sub.name}
                fallback={c.sub.coachId ? { id: c.sub.coachId, name: c.sub.coachName ?? "" } : undefined}
                substitute={split?.levelCoaches?.[c.sub.id]}
                staff={staff}
                onPick={(id) => setLevelCoach(c.sub!.id, id)}
              />
            )}
            {v?.mode === "scaled" && <span className="sb-tag">{`${t("board.adapted")} ${v.scale ?? 100}%`}</span>}
            {same && <span className="sb-tag">{t("sb.sameAs").replace("{c}", same.name)}</span>}
          </div>
          <div className="sb-r2">
            {swim && division && !c.lane && (
              <button
                className={`sb-lanebtn${c.laneOverride ? " today" : ""}`}
                onClick={(e) => {
                  e.stopPropagation();
                  setLanePop((p) => (p === c.id ? null : c.id));
                }}
                title={t("sb.changeLanes")}
              >
                {c.subLanes.length ? `${c.subLanes.length > 1 ? t("sb.lanes") : t("sb.lane")} ${laneLabel(c.subLanes)}` : t("sb.noLanes")} <Pencil size={11} />
              </button>
            )}
            {swim && division && !c.lane && c.subLanes.length > 1 && !c.perLane && (
              <button
                className="bd-link sb-lanesplit"
                title={t("sb.perLaneHint")}
                onClick={(e) => {
                  e.stopPropagation();
                  splitLanes(c);
                }}
              >
                {t("sb.splitLanes")}
              </button>
            )}
            {c.perLane && !c.lane && (
              <button
                className="bd-link sb-lanesplit"
                onClick={(e) => {
                  e.stopPropagation();
                  setMergeAsk(c.id);
                }}
              >
                {t("sb.mergeLanes")}
              </button>
            )}
            <span className="sb-stats">{stats(w) || t("sb.empty")}</span>
          </div>
          {mergeAsk === c.id && (
            <div className="sb-lanepop" onClick={(e) => e.stopPropagation()}>
              <span>{t("sb.mergeAsk").replace("{c}", c.sub?.name ?? "")}</span>
              <div className="sb-lanefoot">
                <button className="bd-btn bd-btn-primary sb-sm" onClick={() => mergeLanes(c)}>
                  {t("sb.mergeLanes")}
                </button>
                <button className="bd-link" onClick={() => setMergeAsk(null)}>
                  {t("common.cancel")}
                </button>
              </div>
            </div>
          )}
          {lanePop === c.id && (
            <div className="sb-lanepop" onClick={(e) => e.stopPropagation()}>
              <span>{t("sb.lanesFor").replace("{c}", c.name)}</span>
              <div className="sb-lanenums">
                {Array.from({ length: Math.max(laneCount || 8, ...c.subLanes) }, (_, i) => i + 1).map((n) => {
                  const taken = others.some((o) => o.sub?.id !== c.sub?.id && o.lanes.includes(n));
                  return (
                    <button key={n} className={`${c.subLanes.includes(n) ? "on" : ""}${taken ? " taken" : ""}`} title={taken ? t("sb.laneTaken") : undefined} onClick={() => toggleLane(c, n)}>
                      {n}
                    </button>
                  );
                })}
              </div>
              {c.laneOverride ? (
                <div className="sb-lanefoot">
                  <span>{t("sp.thisSessionOnly")}</span>
                  <button className="bd-link" onClick={() => lanesPermanent(c)}>
                    {t("sp.makePermanent")}
                  </button>
                  <button className="bd-link" onClick={() => lanesBack(c)}>
                    {t("sp.backToDefault")}
                  </button>
                </div>
              ) : (
                <div className="sb-lanefoot">
                  <span>{t("sb.lanesTodayHint")}</span>
                </div>
              )}
            </div>
          )}
          {division && cols.length > 1 && (
            <div className="sb-r3" onClick={(e) => e.stopPropagation()}>
              <select
                value=""
                onChange={(e) => {
                  if (e.target.value) copyFrom(c.id, e.target.value);
                }}
                aria-label={t("sb.copyFrom")}
              >
                <option value="">{t("sb.copyFrom")}</option>
                {others.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.name}
                  </option>
                ))}
              </select>
              <button className="bd-btn sb-sm" onClick={() => applyAll(c.id)} title={t("sb.applyAllHint")}>
                {t("sb.applyAll")}
              </button>
            </div>
          )}
        </div>

        <div className="sb-col-b">
          {parts.map((p, i) => {
            const isOpen = open?.col === c.id && open.id === p.id;
            return (
              <div
                key={p.id}
                className={`sb-part${isOpen ? " open" : ""}${over?.col === c.id && over.idx === i ? " over" : ""}`}
                onDragOver={(e) => {
                  if (!dragPart.current) return;
                  e.preventDefault();
                  e.stopPropagation();
                  if (over?.col !== c.id || over.idx !== i) setOver({ col: c.id, idx: i });
                }}
                onDrop={(e) => dropOn(e, c.id, i)}
              >
                <div
                  className="sb-row"
                  role="button"
                  tabIndex={0}
                  title={readOnly ? undefined : t("sw.clickToEdit")}
                  onClick={(e) => {
                    e.stopPropagation();
                    setActive(c.id);
                    if (readOnly) return;
                    setOpen(isOpen ? null : { col: c.id, id: p.id });
                    setDraft(partText(p));
                    setScaleBy(p.scaleBy ?? "distance");
                  }}
                >
                  {!readOnly && (
                    <span
                      className="sb-grip"
                      draggable
                      title={t("sb.dragPart")}
                      onClick={(e) => e.stopPropagation()}
                      onDragStart={(e) => {
                        dragPart.current = { col: c.id, idx: i };
                        e.dataTransfer.effectAllowed = "copyMove";
                        e.dataTransfer.setData("text/plain", p.id);
                      }}
                      onDragEnd={() => {
                        dragPart.current = null;
                        setOver(null);
                      }}
                    >
                      <GripVertical size={13} />
                    </span>
                  )}
                  <KindTag kind={p.kind} />
                  <span className="sb-pname">{label(p)}</span>
                  {p.source === "written" && <span className="sw-own">{t("sw.written")}</span>}
                  {!!p.scale && p.scale !== 100 && (
                    <span className="sb-pct" title={t("sb.scaledHint")}>
                      {p.scale}%
                    </span>
                  )}
                  <span className="sb-pmeta" title={p.minutes || blockMin(p) ? t("sb.estTime") : undefined}>
                    {statsOf([p])}
                  </span>
                  {!readOnly && (
                    <button
                      className="sb-rm"
                      title={t("sw.remove")}
                      aria-label={t("sw.remove")}
                      onClick={(e) => {
                        e.stopPropagation();
                        if (isOpen) setOpen(null);
                        setParts(c.id, parts.filter((x) => x.id !== p.id));
                      }}
                    >
                      <X size={12} />
                    </button>
                  )}
                </div>
                {isOpen && (
                  <div onClick={(e) => e.stopPropagation()}>
                    {isExerciseList(p.steps) ? (
                      // a gym part built in the exercise table: edited as a table here too
                      <StrengthTable
                        compact
                        steps={p.steps}
                        setSteps={(next) => {
                          const cur = partsOf(c.id).find((x) => x.id === p.id);
                          if (!cur) return;
                          const steps = typeof next === "function" ? next(cur.steps) : next;
                          setParts(c.id, partsOf(c.id).map((x) => (x.id === p.id ? { ...x, steps, scale: undefined, scaleBy: undefined } : x)));
                        }}
                      />
                    ) : (
                    <textarea
                      className="sb-text"
                      dir="auto"
                      autoFocus
                      value={draft}
                      rows={Math.min(10, Math.max(3, draft.split("\n").length + 1))}
                      onChange={(e) => setDraft(e.target.value)}
                      onBlur={() => commitDraft(c.id, p)}
                    />
                    )}
                    <div className="sb-scale">
                      <span>{t("sb.amount")}</span>
                      {SCALES.map((n) => (
                        <button
                          key={n}
                          className={(p.scale ?? 100) === n ? "on" : ""}
                          onMouseDown={(e) => e.preventDefault()}
                          onClick={() => scaleTo(c.id, p, n)}
                        >
                          {n}%
                        </button>
                      ))}
                      <label>
                        <input
                          type="number"
                          aria-label="%"
                          min={10}
                          max={200}
                          step={5}
                          value={pctDraft || (SCALES.includes(p.scale ?? 100) ? "" : String(p.scale))}
                          placeholder="%"
                          onChange={(e) => setPctDraft(e.target.value)}
                          onKeyDown={(e) => e.key === "Enter" && scaleTo(c.id, p, Number(pctDraft))}
                          onBlur={() => pctDraft && scaleTo(c.id, p, Number(pctDraft))}
                        />
                        %
                      </label>
                      <span className="sb-scaleby" role="radiogroup" aria-label={t("sb.scaleBy")}>
                        {(["distance", "reps"] as ScaleBy[]).map((b) => (
                          <button
                            key={b}
                            role="radio"
                            aria-checked={scaleBy === b}
                            className={scaleBy === b ? "on" : ""}
                            title={t(`sb.scaleBy.${b}.hint`)}
                            onMouseDown={(e) => e.preventDefault()}
                            onClick={() => pickScaleBy(c.id, p, b)}
                          >
                            {t(`sb.scaleBy.${b}`)}
                          </button>
                        ))}
                      </span>
                    </div>
                    <div className="sb-pfoot">
                      <span>
                        {t("sw.onlyHere")}
                        {p.source === "block" ? t("sw.onlyHereBlock") : ""}
                      </span>
                      {p.source === "written" && (
                        <button className="bd-link" onMouseDown={(e) => e.preventDefault()} onClick={() => saveAsBlock(c.id, p)}>
                          {t("blk.saveAs")}
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </div>
            );
          })}
          {readOnly ? (
            <div className="sb-drop">{t("sw.multiSport")}</div>
          ) : writing === c.id ? (
            <div className="sb-write" onClick={(e) => e.stopPropagation()}>
              <textarea dir="auto" autoFocus rows={5} value={text} placeholder={t("sw.writePh")} onChange={(e) => setText(e.target.value)} />
              <div className="sb-write-foot">
                <label>
                  <input type="checkbox" checked={alsoBlock} onChange={(e) => setAlsoBlock(e.target.checked)} /> {t("sb.alsoBlock")}
                </label>
                <button className="bd-btn sb-sm" onClick={() => (setWriting(null), setText(""))}>
                  {t("common.cancel")}
                </button>
                <button className="bd-btn bd-btn-primary sb-sm" disabled={!text.trim()} onClick={() => addWritten(c.id)}>
                  {t("sb.add")}
                </button>
              </div>
            </div>
          ) : (
            <div className="sb-drop">{parts.length ? t("sb.dropMore") : isActive || !division ? t("sb.dropEmpty") : t("sb.clickToBuild").replace("{c}", c.name)}</div>
          )}
        </div>

        {division && !c.lane && (noteOpen[c.id] || levelNote) && (
          <div className="sb-lvnote" onClick={(e) => e.stopPropagation()}>
            <input
              className="bd-text"
              value={levelNote}
              autoFocus={noteOpen[c.id] && !v?.note}
              placeholder={t("sb.levelNotePh").replace("{c}", c.name)}
              onChange={(e) => setNoteDraft((d) => ({ ...d, [c.id]: e.target.value }))}
              onBlur={() => saveLevelNote(c)}
            />
          </div>
        )}
        <div className="sb-col-f" onClick={(e) => e.stopPropagation()}>
          {!readOnly && (
            <button
              className="bd-link"
              onClick={() => {
                setActive(c.id);
                setOpen(null);
                setText("");
                setWriting(c.id);
              }}
            >
              <PenLine size={13} /> {t("sw.write")}
            </button>
          )}
          {division && !c.lane && !noteOpen[c.id] && !levelNote && (
            <button className="bd-link" onClick={() => setNoteOpen((o) => ({ ...o, [c.id]: true }))}>
              + {t("sb.levelNote")}
            </button>
          )}
          <button className="bd-link sb-end" onClick={() =>
              onOpenEditor({ ...((w as Training) ?? blank()), ...extrasFor(workRef.current) }, (tr) => {
                // plan lines written in the editor that no block gives are the coach's own
                setOwn(ownOf({ ...tr, ownPlan: undefined }, derivedFor({ ...workRef.current, [c.id]: tr })));
                return apply({ [c.id]: tr }) as Promise<void>;
              })
            }
          >
            <Pencil size={12} /> {t("sw.openEditor")}
          </button>
        </div>
      </div>
    );
  };

  const derived = derivedFor(work);
  const lineCount = (v?: string) => (v ?? "").split("\n").filter((l) => l.trim()).length;
  const levelSplit = division ? emphasisFor(work) : null;
  const planCount =
    PLAN_KEYS.reduce((n, k) => n + (k === "emphasis" && levelSplit ? 0 : derived[k].length) + lineCount(own[k]), 0) +
    (levelSplit ? levelSplit.all.length + cols.reduce((n, c) => n + (levelSplit.per[c.id]?.length ?? 0) + lineCount(own.levelEmphasis?.[c.id]), 0) : 0);
  const poolKind = swim ? "swim" : "land";
  const locName = place || facility?.name || t("sb.noPlace");
  const locInfo = swim && facility ? [facility.length ? `${facility.length} ${t("sb.meters")}` : "", division && laneCount ? `${laneCount} ${t("sb.lanes")}` : ""].filter(Boolean).join(" · ") : "";
  const facilityList = swim ? [...facilities].sort((a, b) => Number(b.kind === "pool") - Number(a.kind === "pool")) : facilities;

  return (
    <>
      <div className="sb-main">
        <div className="sb-title">
          <div className="sb-locwrap" ref={locRef}>
            <button
              className={`sb-loc${locOverride ? " today" : ""}${place || facility ? "" : " none"}`}
              onClick={() => {
                setPlaceDraft(place);
                setLocOpen((o) => !o);
              }}
              aria-expanded={locOpen}
              title={t("sb.where")}
            >
              <MapPin size={14} />
              <b>{locName}</b>
              {locInfo && <small>{locInfo}</small>}
              <Pencil size={11} />
            </button>
            {locOpen && (
              <div className="sb-locpop" role="dialog" aria-label={t("sb.where")}>
                <span className="sb-locpop-h">{t("sb.whereToday")}</span>
                {facilityList.map((f) => (
                  <button key={f.id} className={!place && f.id === facilityId ? "on" : ""} onClick={() => pickFacility(f.id)}>
                    <b>{f.name}</b>
                    {f.kind === "pool" && <small>{[f.length ? `${f.length} ${t("sb.meters")}` : "", f.laneCount ? `${f.laneCount} ${t("sb.lanes")}` : ""].filter(Boolean).join(" · ")}</small>}
                    {f.id === defaultFacilityId && <em>{t("sb.groupDefault")}</em>}
                  </button>
                ))}
                <label className="sb-place">
                  <span>{t("sb.otherPlace")}</span>
                  <input
                    className="bd-text"
                    dir="auto"
                    value={placeDraft}
                    placeholder={t("sb.otherPlacePh")}
                    onChange={(e) => setPlaceDraft(e.target.value)}
                    onKeyDown={(e) => e.key === "Enter" && savePlace()}
                  />
                  <button className="bd-btn sb-sm" disabled={!placeDraft.trim() || placeDraft.trim() === place} onClick={savePlace}>
                    {t("common.save")}
                  </button>
                </label>
                {locOverride && (
                  <div className="sb-lanefoot">
                    <span>{t("sp.thisSessionOnly")}</span>
                    {!place && group && swim && (
                      <button className="bd-link" onClick={locationPermanent}>
                        {t("sp.makePermanent")}
                      </button>
                    )}
                    <button className="bd-link" onClick={locationBack}>
                      {t("sp.backToDefault")}
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
          {!occ.personal && <CoachPicker what={t("cp.session")} fallback={sessionCoach} substitute={split?.coachId} staff={staff} onPick={setSessionCoach} />}
          {division && <small>· {swim ? t("sb.perLane") : t("sb.perGroup")}</small>}
          {divisions.length > 1 && (
            <span className="sb-divs" role="tablist">
              {divisions.map((d) => (
                <button key={d.id} role="tab" aria-selected={d.id === division?.id} className={d.id === division?.id ? "on" : ""} onClick={() => setDivId(d.id)}>
                  {d.name}
                </button>
              ))}
            </span>
          )}
          {division && group && allMembers.length > 0 && (
            <button className="bd-btn sb-sm sb-levelsbtn" onClick={() => setLevelsFor("")}>
              <Users size={13} /> {t("lv.open")}
              {away > 0 && <small className="sb-away" title={t("ad.awayHint")}>{t("ad.awayCount").replace("{n}", String(away))}</small>}
            </button>
          )}
        </div>

        <div className={`sb-pool sb-${poolKind}${division ? "" : " single"}`}>
          {items.map((it, i) => (
            <div key={it.col ? it.col.id : `free-${it.free}`} className="sb-slot" style={{ flex: it.col ? `${Math.max(1, it.col.lanes.length)} 1 0` : "none" }}>
              {i > 0 && swim && <span className="sb-rope" />}
              {it.col ? (
                column(it.col, cols.indexOf(it.col))
              ) : (
                <div className="sb-free" title={t("sb.freeLane")}>
                  <b>{it.free}</b>
                  <small>{t("sb.free")}</small>
                </div>
              )}
            </div>
          ))}
        </div>

        <div className="sb-notes">
          <b>{t("sb.notes")}</b>
          <textarea
            dir="auto"
            rows={3}
            value={notes}
            placeholder={t("sb.notesPh")}
            onFocus={() => (notesFocused.current = true)}
            onChange={(e) => setNotes(e.target.value)}
            onBlur={saveNotes}
          />
        </div>

        <div className={`sb-plan${planOpen ? " open" : ""}`}>
          <button type="button" className="sb-plan-head" aria-expanded={planOpen} onClick={togglePlan}>
            <b>{t("coach.title")}</b>
            {planOpen ? <small>{t("sb.planHint")}</small> : <small>{planCount ? t("sb.planLines").replace("{n}", String(planCount)) : t("sd.none")}</small>}
          </button>
          {planOpen && <div className="sb-plan-grid">
            {PLAN_KEYS.map((k) => {
              if (k === "emphasis" && levelSplit)
                return (
                  <div className="sb-plan-f sb-plan-wide" key={k}>
                    <label>{t(PLAN_LABEL[k])}</label>
                    <div className="sb-plan-lvls">
                      {[{ id: "", name: t("sb.allLevels"), color: "var(--text-faint)" }, ...cols].map((c) => {
                        const items = c.id ? (levelSplit.per[c.id] ?? []) : levelSplit.all;
                        const value = c.id ? (own.levelEmphasis?.[c.id] ?? "") : (own.emphasis ?? "");
                        return (
                          <div className="sb-plan-lvl" key={c.id || "all"} style={{ ["--c" as string]: c.color }}>
                            <span className="sb-plan-lvname">{c.name}</span>
                            <div className="sb-plan-lvbody">
                              {items.length > 0 && (
                                <ul className="sb-plan-auto">
                                  {items.map((i) => (
                                    <li key={i.text} title={t("sb.fromBlock").replace("{b}", i.block)}>
                                      <span>{i.text}</span>
                                      <small>{i.block}</small>
                                    </li>
                                  ))}
                                </ul>
                              )}
                              <textarea
                                id={c.id ? `sbp-emphasis-${c.id}` : "sbp-emphasis"}
                                dir="auto"
                                rows={1}
                                value={value}
                                placeholder={c.id ? t("sb.levelEmphPh").replace("{c}", c.name) : t("sb.allEmphPh")}
                                onFocus={() => (ownFocused.current = true)}
                                onChange={(e) => (c.id ? setLevelOwn(c.id, e.target.value) : setOwnField("emphasis", e.target.value))}
                                onBlur={saveOwn}
                              />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              const items = derived[k];
              return (
                <div className="sb-plan-f" key={k}>
                  <label htmlFor={`sbp-${k}`}>{t(PLAN_LABEL[k])}</label>
                  {items.length > 0 && (
                    <ul className="sb-plan-auto">
                      {items.map((i) => (
                        <li key={i.text} title={t("sb.fromBlock").replace("{b}", i.block)}>
                          <span>{i.text}</span>
                          <small>{i.block}</small>
                        </li>
                      ))}
                    </ul>
                  )}
                  <textarea
                    id={`sbp-${k}`}
                    dir="auto"
                    rows={k === "goal" ? 1 : 2}
                    value={own[k] ?? ""}
                    placeholder={items.length ? t("sb.planAdd") : t(`${PLAN_LABEL[k]}.hint`)}
                    onFocus={() => (ownFocused.current = true)}
                    onChange={(e) => setOwnField(k, e.target.value)}
                    onBlur={saveOwn}
                  />
                </div>
              );
            })}
          </div>}
        </div>
        {error && <div className="bd-error">{t("board.error")}</div>}
        {children}
      </div>

      <SessionLibrary
        sport={sport}
        target={{ name: nameOf(activeCol), color: activeCol.color }}
        trainings={trainings}
        onAddBlock={(b) => addBlock(activeCol.id, b)}
        onUseSaved={(tr) => placeSaved(activeCol.id, tr)}
        onAddTest={(p) => addTest(activeCol.id, p)}
      />

      {whoOpen && group && (
        <WhoComesDialog
          occ={occ}
          group={group}
          split={split}
          weekSessions={weekSessions}
          members={allMembers}
          nameOf={athleteName}
          run={(job) => enqueue(job)}
          setSplit={setSplit}
          onGroupChanged={onGroupChanged}
          onClose={() => setWhoOpen(false)}
        />
      )}
      {levelsFor !== null && division && group && (
        <LevelsDialog
          occ={occ}
          group={group}
          division={division}
          split={split}
          members={allMembers}
          weekSessions={weekSessions}
          nameOf={athleteName}
          focus={levelsFor || undefined}
          run={(job) => enqueue(job)}
          setSplit={setSplit}
          onGroupChanged={onGroupChanged}
          onClose={() => setLevelsFor(null)}
        />
      )}

      {toast && (
        <div className="sb-toast" role="status">
          <span>{toast.text}</span>
          <button
            onClick={() => {
              const prev = toast.prev;
              setToast(null);
              apply(prev);
            }}
          >
            {t("board.undo")}
          </button>
        </div>
      )}
    </>
  );
}
