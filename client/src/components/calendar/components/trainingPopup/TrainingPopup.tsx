import type { Training, TrainingType, WorkoutStep, SetType, EnduranceSet, Level } from "@/shared/types";
import { LEVELS } from "@/shared/types";
import { useState, useMemo } from "react";
import { useLang } from "@/i18n/LanguageContext";

import {
  WorkoutVisualizer,
  WorkoutTextEditor,
  SportMetricSelector,
  BlockTools,
} from "./components";
import { INTENSITY_COLORS } from "./components/workoutVisualizer/WorkoutVisualizer";
import ListField from "./components/listField/ListField";
import { parseWorkoutText, workoutStepsToText } from "./utils";
import StrengthTable from "@/exercises/StrengthTable";
import MuscleMapCard from "@/exercises/MuscleMapCard";
import { useStrengthUi } from "@/exercises/useStrengthUi";
import { useExerciseCatalog } from "@/exercises/catalog";
import { exerciseMinutes, isExerciseList, looksLikeExerciseText, parseExerciseText, totalSets } from "@/exercises/strengthText";
import "./TrainingPopup.css";

/** A multi-sport workout is a sequence of segments; each has its own sport and its own steps. */
interface Segment {
  id: string;
  sport: TrainingType;
  steps: WorkoutStep[];
}

function toSegments(training: Training): Segment[] {
  const out: Segment[] = [];
  for (const step of training.steps ?? []) {
    const sport = step.sport ?? training.type;
    const last = out[out.length - 1];
    if (last && last.sport === sport) last.steps.push(step);
    else out.push({ id: crypto.randomUUID(), sport, steps: [step] });
  }
  return out.length ? out : [{ id: crypto.randomUUID(), sport: training.type, steps: [] }];
}

/** "performed": the workout as it was actually done (feedback "with changes"); one save, nothing goes to the library */
type PopupMode = "normal" | "libraryNew" | "libraryEdit" | "calendarSchedule" | "performed";

interface Props {
  training: Training;
  onSave: (training: Training) => void;
  onClose: () => void;
  groupName?: string;
  onSaveOneTime?: (training: Training) => void;
  onSaveLibrary?: (training: Training) => void;
  isGroupSchedule?: boolean;
  mode?: PopupMode;
  onSaveAsNew?: (training: Training) => void;
  /** Library "new" mode only: saves the written steps as a reusable block instead of a workout. */
  onSaveAsBlock?: (training: Training) => void;
  /** Editing a saved block (library): one "save block" action. */
  isBlock?: boolean;
  onUpdateExisting?: (training: Training) => void;
  onDeleteTraining?: (training: Training) => void | Promise<void>;
  /** a line above the name: what this editor is for */
  banner?: string;
}

export default function TrainingPopup({ 
  training, 
  onSave, 
  onClose,
  onSaveOneTime,
  onSaveLibrary,
  isGroupSchedule,
  mode = "normal",
  onSaveAsNew,
  onSaveAsBlock,
  isBlock,
  onUpdateExisting,
  onDeleteTraining,
  banner,
}: Props) {
  const { t } = useLang();
  const [title, setTitle] = useState(training.title || "");
  const [description, setDescription] = useState(training.description || "");
  const [segments, setSegments] = useState<Segment[]>(() => toSegments(training));
  const [activeSeg, setActiveSeg] = useState(0);
  const seg = segments[Math.min(activeSeg, segments.length - 1)];
  const type = segments[0].sport; // the workout's primary sport (first segment)
  const steps = useMemo(() => segments.flatMap((s) => s.steps), [segments]);
  const setSegSteps = (id: string, next: WorkoutStep[] | ((prev: WorkoutStep[]) => WorkoutStep[])) =>
    setSegments((prev) =>
      prev.map((s) => (s.id === id ? { ...s, steps: typeof next === "function" ? next(s.steps) : next } : s))
    );
  const setSegSport = (id: string, sport: TrainingType) =>
    setSegments((prev) => prev.map((s) => (s.id === id ? { ...s, sport } : s)));
  const removeSegment = (id: string) => {
    setSegments((prev) => (prev.length > 1 ? prev.filter((s) => s.id !== id) : prev));
    setActiveSeg(0);
  };
  // gym segments: the exercise table (default for a new or table-built workout) or free text
  const strengthUi = useStrengthUi();
  const catalog = useExerciseCatalog();
  const [views, setViews] = useState<Record<string, "table" | "text">>({});
  const viewOf = (s: Segment) =>
    s.sport !== "gym" ? "text" : (views[s.id] ?? (s.steps.length === 0 || isExerciseList(s.steps) ? "table" : "text"));
  const switchView = (s: Segment, to: "table" | "text") => {
    // to the table: text steps become exercise rows (catalog names are linked); to text: the rows stay until the text is edited
    if (to === "table" && s.steps.length && !isExerciseList(s.steps)) setSegSteps(s.id, parseExerciseText(workoutStepsToText(s.steps), catalog.all));
    setViews((v) => ({ ...v, [s.id]: to }));
  };
  // gym text: exercise lines go back into exercise rows; any other text is read by the workout parser
  const gymParse = (text: string, sport: TrainingType) =>
    looksLikeExerciseText(text) ? { blocks: parseExerciseText(text, catalog.all), errors: [] } : (parseWorkoutText(text, sport) as { blocks: WorkoutStep[]; errors: string[] });
  const [notes, setNotes] = useState(training.notes || "");
  const [goal, setGoal] = useState(training.goal || "");
  const [skills, setSkills] = useState(training.skills || "");
  const [emphasis, setEmphasis] = useState(training.emphasis || "");
  const [successCriteria, setSuccessCriteria] = useState(training.successCriteria || "");
  const [levels, setLevels] = useState<Level[]>(training.levels ?? []);
  const [audience, setAudience] = useState(training.audience || "");
  const [duration, setDuration] = useState(training.duration ? String(training.duration) : "");
  const [showDesc, setShowDesc] = useState(!!(training.description || training.notes));
  const [metrics, setMetrics] = useState({
    runFormat: "distance" as "time" | "distance",
    bikeMetric: "power" as "time" | "distance" | "power" | "hr",
    swimPoolSize: 25,
    useHR: false,
    usePace: false,
    usePower: false,
  });

  // a block brings its coaching plan along: filled into an empty field, otherwise added under the existing text with the block name
  const addPlanFrom = (b: { name: string; goal?: string; skills?: string; emphasis?: string; successCriteria?: string }) => {
    const merge = (cur: string, add?: string) => {
      const a = (add ?? "").trim();
      if (!a || cur.includes(a)) return cur;
      return cur.trim() ? `${cur.trim()}
${b.name}: ${a}` : a;
    };
    setGoal((c) => merge(c, b.goal));
    // list fields: the block's items are added as extra items (no duplicates)
    const mergeList = (cur: string, add?: string) => {
      const have = cur.split("\n").map((x) => x.trim()).filter(Boolean);
      const extra = (add ?? "").split("\n").map((x) => x.trim()).filter((x) => x && !have.includes(x));
      return [...have, ...extra].join("\n");
    };
    setSkills((c) => mergeList(c, b.skills));
    setEmphasis((c) => mergeList(c, b.emphasis));
    setSuccessCriteria((c) => mergeList(c, b.successCriteria));
  };

  // ========================
  // 🎯 CALCULATION LOGIC
  // ========================

  function calculateSummary(steps: WorkoutStep[]) {
    let totalDistance = 0;
    let totalDuration = 0;
    const zones: Record<string, number> = {};

    steps.forEach((step) => {
      if (!("mode" in step) || step.exercise) return;

      const s = step as any;
      const reps = s.reps ?? 1;

      if (s.mode === "distance") {
        const distance = s.distance ?? 0;
        const dist = s.unit === "km" ? distance * reps : (distance * reps) / 1000;
        totalDistance += dist;

        if (s.duration) {
          totalDuration += s.duration * reps;
        }

        if (s.intensity) {
          zones[s.intensity] = (zones[s.intensity] ?? 0) + dist;
        }
      }

      if (s.mode === "time") {
        const time = (s.duration ?? 0) * reps;
        totalDuration += time;

        if (s.intensity) {
          zones[s.intensity] = (zones[s.intensity] ?? 0) + time;
        }
      }
    });

    // gym exercise rows: sets x (work + rest), in minutes
    totalDuration += exerciseMinutes(steps);

    return { totalDistance, totalDuration, zones };
  }

  function getZonePercentages(zones: Record<string, number>, total: number) {
    const result: Record<string, number> = {};
    if (!zones) return result;

    Object.keys(zones).forEach((zone) => {
      result[zone] = total > 0 ? (zones[zone] / total) * 100 : 0;
    });

    return result;
  }

  function formatTime(seconds: number) {
    const h = Math.floor(seconds / 3600);
    const m = Math.floor((seconds % 3600) / 60);
    const s = seconds % 60;

    if (h > 0) {
      return `${h}:${m.toString().padStart(2, "0")}:${s.toString().padStart(2, "0")}`;
    }
    return `${m}:${s.toString().padStart(2, "0")}`;
  }

  // ========================
  // 🎯 PRESET HANDLING
  // ========================

  function getDefaultSet(presetType: SetType): EnduranceSet[] {
    const base = { intensity: "Z2", reps: 1 };

    switch (presetType) {
      case "warmup":
        return [{ ...base, id: crypto.randomUUID(), setType: "warmup", mode: "time", duration: 10, intensity: "Z1" }];
      case "cooldown":
        return [{ ...base, id: crypto.randomUUID(), setType: "cooldown", mode: "time", duration: 8, intensity: "Z1" }];
      case "steady":
        return [{ ...base, id: crypto.randomUUID(), setType: "steady", mode: "time", duration: 20, intensity: "Z2" }];
      case "interval2":
        return [{ ...base, id: crypto.randomUUID(), setType: "interval2", reps: 6, mode: "time", duration: 2, rest: 60, intensity: "Z4" }];
      case "interval3":
        return [
          { ...base, id: crypto.randomUUID(), setType: "interval3", reps: 5, mode: "time", duration: 3, rest: 30, intensity: "Z4" },
          { ...base, id: crypto.randomUUID(), setType: "steady", reps: 5, mode: "time", duration: 2, intensity: "Z2" }
        ];
      case "rampup":
        return [
          { ...base, id: crypto.randomUUID(), setType: "rampup", mode: "time", duration: 5, intensity: "Z2" },
          { ...base, id: crypto.randomUUID(), setType: "rampup", mode: "time", duration: 5, intensity: "Z3" },
          { ...base, id: crypto.randomUUID(), setType: "rampup", mode: "time", duration: 5, intensity: "Z4" }
        ];
      case "rampdown":
        return [
          { ...base, id: crypto.randomUUID(), setType: "rampdown", mode: "time", duration: 5, intensity: "Z4" },
          { ...base, id: crypto.randomUUID(), setType: "rampdown", mode: "time", duration: 5, intensity: "Z3" },
          { ...base, id: crypto.randomUUID(), setType: "rampdown", mode: "time", duration: 5, intensity: "Z2" }
        ];
      case "drill":
        return [{ ...base, id: crypto.randomUUID(), setType: "drill", mode: "distance", distance: 200, unit: "m", intensity: "Z1" }];
      default:
        return [];
    }
  }

  function addPreset(presetType: SetType) {
    const newSets = getDefaultSet(presetType);
    setSegSteps(seg.id, (prev) => [...prev, ...newSets]);
  }

  function handleDragOver(e: React.DragEvent) {
    e.preventDefault();
    e.dataTransfer.dropEffect = "move";
  }

  function handleDrop(e: React.DragEvent) {
    e.preventDefault();
    const presetType = e.dataTransfer.getData("presetType") as SetType;
    if (presetType) {
      addPreset(presetType);
    }
  }

  function insertPresetAt(segId: string, type: SetType, index: number) {
    const newSets = getDefaultSet(type);
    setSegSteps(segId, (prev) => {
      const updated = [...prev];
      updated.splice(index, 0, ...newSets);
      return updated;
    });
  }

  const summary = useMemo(() => {
    const data = calculateSummary(steps);
    const isDistanceBased = data.totalDistance > 0;
    const total = isDistanceBased ? data.totalDistance : data.totalDuration;
    const zonePercentages = getZonePercentages(data.zones, total);

    return {
      ...data,
      isDistanceBased,
      zonePercentages,
    };
  }, [steps]);

  // ========================
  // 💾 SAVE ACTION
  // ========================

  const buildUpdatedTraining = (): Training => ({
    ...training,
    title,
    description,
    type,
    // one segment: plain workout (no per-step sport); several: every step carries its segment's sport
    steps: segments.length > 1 ? segments.flatMap((s) => s.steps.map((st) => ({ ...st, sport: s.sport }))) : steps.map(({ sport: _s, ...st }) => st as WorkoutStep),
    notes,
    goal,
    skills,
    emphasis,
    successCriteria,
    levels,
    audience,
    duration: Number(duration) > 0 ? Number(duration) : undefined,
    creationDate: training.creationDate,
    id: training.id,
  });

  const save = () => {
    if (isGroupSchedule && onSaveOneTime) return;
    
    onSave(buildUpdatedTraining());
    onClose();
  };

  // the exercise table's summary and muscle map: once a gym segment is in the table (or has exercise rows)
  const hasExercises = steps.some((x) => x.exercise) || segments.some((x) => viewOf(x) === "table");
  const planCount = [goal, skills, emphasis, successCriteria].filter((v) => v.replace(/\n/g, "").trim()).length;
  const zoneColor = (z: string) =>
    INTENSITY_COLORS[z] ?? INTENSITY_COLORS[z.charAt(0).toUpperCase() + z.slice(1).toLowerCase()] ?? "var(--accent)";
  const build = buildUpdatedTraining;

  return (
    <div className="popup" onClick={onClose}>
      <div className="tp" onClick={(e) => e.stopPropagation()}>
        {banner && <div className="tp-banner">{banner}</div>}
        {/* HEADER: name (+ block kind) */}
        <div className="tp-head">
          <label className="tp-field tp-title">
            {t("tp.name")}
            <input className="tp-input" value={title} autoFocus={!training.title} placeholder={t("tp.namePh")} onChange={(e) => setTitle(e.target.value)} />
          </label>
          <label className="tp-field tp-duration">
            {t("tp.duration")}
            <input
              className="tp-input"
              type="number"
              min={0}
              step={5}
              inputMode="numeric"
              value={duration}
              placeholder={summary.totalDuration > 0 ? String(Math.round(summary.totalDuration)) : ""}
              title={summary.totalDuration > 0 ? t("tp.durationHint") : undefined}
              onChange={(e) => setDuration(e.target.value)}
            />
          </label>
          <button className="tp-x" onClick={onClose} aria-label={t("board.close")} title={t("board.close")}>
            ✕
          </button>
        </div>

        <div className="tp-body">
          {/* WRITING: one block per sport segment */}
          <div className="tp-main" onDragOver={handleDragOver} onDrop={handleDrop}>
            {segments.map((s, i) => (
              <div
                key={s.id}
                className={`tp-seg${segments.length > 1 ? " multi" : ""}${segments.length > 1 && i === activeSeg ? " active" : ""}`}
                onClick={() => setActiveSeg(i)}
              >
                {(() => {
                  const head = (
                    <>
                      <SportMetricSelector sport={s.sport} onSportChange={(sp) => setSegSport(s.id, sp)} metrics={metrics} onMetricsChange={setMetrics} />
                      {s.sport === "gym" && (
                        <span className="tp-view" role="radiogroup" title={t("gx.viewHint")}>
                          {(["table", "text"] as const).map((v) => (
                            <button key={v} type="button" role="radio" aria-checked={viewOf(s) === v} className={viewOf(s) === v ? "on" : ""} onClick={() => viewOf(s) !== v && switchView(s, v)}>
                              {t(`gx.view.${v}`)}
                            </button>
                          ))}
                        </span>
                      )}
                      {segments.length > 1 && (
                        <button className="tp-link muted" onClick={() => removeSegment(s.id)}>
                          {t("tp.removeSeg")}
                        </button>
                      )}
                    </>
                  );
                  const blockTools = (
                    <BlockTools
                      steps={s.steps}
                      sport={s.sport}
                      title={title}
                      onInsert={(add, atStart, block) => {
                        setSegSteps(s.id, (prev) => (atStart ? [...add, ...prev] : [...prev, ...add]));
                        addPlanFrom(block);
                      }}
                    />
                  );
                  if (viewOf(s) === "table")
                    return (
                      <div className="tp-editor">
                        <div className="tp-seg-head">{head}</div>
                        <StrengthTable
                          steps={s.steps}
                          setSteps={(next) => setSegSteps(s.id, next)}
                          ui={strengthUi}
                          takesPick={s.id === seg.id}
                        />
                        <div className="tp-links">{blockTools}</div>
                      </div>
                    );
                  return (
                    <>
                      <WorkoutTextEditor
                        steps={s.steps}
                        setSteps={(next: any) => setSegSteps(s.id, next)}
                        sport={s.sport}
                        parse={s.sport === "gym" ? gymParse : undefined}
                        head={head}
                      >
                        {blockTools}
                      </WorkoutTextEditor>
                      {/* the intensity bars mean nothing for gym exercise rows */}
                      {!s.steps.some((x) => x.exercise) && (
                      <WorkoutVisualizer
                        compact
                        steps={s.steps}
                        sport={s.sport === "gym" ? "strength" : s.sport}
                        totalDuration={summary.totalDuration}
                        onDropPreset={(pt: SetType, idx: number) => insertPresetAt(s.id, pt, idx)}
                      />
                      )}
                    </>
                  );
                })()}
              </div>
            ))}
          </div>

          {/* SIDE: summary, coaching plan, description & notes */}
          <div className="tp-side">
            {hasExercises && (
              <div className="st-sum">
                <span>
                  <b>{steps.filter((x) => x.exercise).length}</b> {t("gx.exercises")}
                </span>
                ·
                <span>
                  <b>{totalSets(steps)}</b> {t("gx.setsCount")}
                </span>
                ·
                <span>
                  ~<b>{Math.round(exerciseMinutes(steps))}</b> {t("gx.min")}
                </span>
              </div>
            )}
            {hasExercises && <MuscleMapCard steps={steps} ui={strengthUi} />}
            {(!hasExercises || steps.some((x) => !x.exercise)) && (
            <div className="tp-sum">
              <span>
                <b>{summary.totalDistance > 0 ? summary.totalDistance.toFixed(2) : "—"}</b> {t("tp.km")}
              </span>
              ·
              <span>
                {/* the summary adds minutes; formatTime takes seconds */}
                <b>{formatTime(Math.round(summary.totalDuration * 60))}</b> {t("tp.time")}
              </span>
              ·
              <span>
                <b>{Object.keys(summary.zonePercentages).length}</b> {t("tp.zones")}
              </span>
            </div>
            )}
            {Object.entries(summary.zonePercentages).map(([zone, percent]) => (
              <div key={zone} className="tp-zone">
                <span>{zone}</span>
                <div className="tp-zone-bar">
                  <i style={{ width: `${percent}%`, background: zoneColor(zone) }} />
                </div>
                <small>{percent.toFixed(0)}%</small>
              </div>
            ))}

            <div className="tp-box">
              <div className="tp-box-head">
                {t("coach.title")} <small>{planCount}/4</small>
              </div>
              <label className="tp-field">
                {t("coach.level")}
                <select className="tp-input" value={levels[0] ?? ""} onChange={(e) => setLevels(e.target.value ? [e.target.value as Level] : [])}>
                  <option value="">{t("lvl.none")}</option>
                  {LEVELS.map((l) => (
                    <option key={l} value={l}>
                      {t(`lvl.${l}`)}
                    </option>
                  ))}
                </select>
              </label>
              <label className="tp-field">
                {t("coach.audience")}
                <input className="tp-input" value={audience} placeholder={t("coach.audience.hint")} onChange={(e) => setAudience(e.target.value)} />
              </label>
              {(
                [
                  ["goal", goal, setGoal],
                  ["skills", skills, setSkills],
                  ["emphasis", emphasis, setEmphasis],
                  ["success", successCriteria, setSuccessCriteria],
                ] as const
              ).map(([k, value, set]) => (
                <label key={k} className="tp-field">
                  {t(`coach.${k}`)}
                  {k !== "goal" ? (
                    <ListField value={value} onChange={set} placeholder={t(`coach.${k}.hint`)} />
                  ) : (
                    <textarea className="tp-input" placeholder={t(`coach.${k}.hint`)} value={value} onChange={(e) => set(e.target.value)} rows={2} />
                  )}
                </label>
              ))}
            </div>

            <div className="tp-box">
              <div className="tp-box-head">
                {t("tp.descNotes")}
                <button className="tp-link" onClick={() => setShowDesc((v) => !v)} aria-expanded={showDesc}>
                  {showDesc ? t("tp.hide") : t("tp.show")}
                </button>
              </div>
              {showDesc && (
                <>
                  <label className="tp-field">
                    {t("tp.description")}
                    <textarea className="tp-input" placeholder={t("tp.descPh")} value={description} onChange={(e) => setDescription(e.target.value)} rows={2} />
                  </label>
                  <label className="tp-field">
                    {t("tp.notes")}
                    <textarea className="tp-input" placeholder={t("tp.notesPh")} value={notes} onChange={(e) => setNotes(e.target.value)} rows={3} />
                  </label>
                </>
              )}
            </div>
          </div>
        </div>

        {/* ACTIONS: main action first, like every dialog in the app */}
        <div className="tp-actions">
          {mode === "libraryNew" ? (
            <>
              <button className="tp-btn primary" onClick={() => onSave(build())}>
                {t("tp.saveLibrary")}
              </button>
              {onSaveAsBlock && (
                <button className="tp-btn" onClick={() => onSaveAsBlock(build())} disabled={steps.length === 0}>
                  {t("blk.saveAs")}
                </button>
              )}
            </>
          ) : mode === "libraryEdit" && isBlock ? (
            <button className="tp-btn primary" onClick={() => onUpdateExisting?.(build())}>
              {t("blk.saveBlock")}
            </button>
          ) : mode === "libraryEdit" ? (
            <>
              <button className="tp-btn primary" onClick={() => onUpdateExisting?.(build())}>
                {t("tp.update")}
              </button>
              <button className="tp-btn" onClick={() => onSaveAsNew?.(build())}>
                {t("tp.saveAsNew")}
              </button>
              {onDeleteTraining && (
                <button className="tp-btn danger" onClick={() => onDeleteTraining(build())}>
                  {t("tp.deleteLibrary")}
                </button>
              )}
            </>
          ) : mode === "performed" ? (
            <button className="tp-btn primary" onClick={() => onSaveOneTime?.(build())}>
              {t("fb.saveDone")}
            </button>
          ) : mode === "calendarSchedule" ? (
            <>
              <button className="tp-btn primary" onClick={() => onSaveOneTime?.(build())}>
                {t("tp.scheduleOnce")}
              </button>
              <button className="tp-btn" onClick={() => onSaveLibrary?.(build())}>
                {t("tp.scheduleSaveLibrary")}
              </button>
              {onDeleteTraining && (
                <button className="tp-btn danger" onClick={() => onDeleteTraining(build())}>
                  {t("tp.removeCalendar")}
                </button>
              )}
            </>
          ) : isGroupSchedule && onSaveOneTime && onSaveLibrary ? (
            <>
              <button className="tp-btn primary" onClick={() => onSaveOneTime(build())}>
                {t("tp.saveScheduleOnce")}
              </button>
              <button className="tp-btn" onClick={() => onSaveLibrary(build())}>
                {t("tp.saveLibrarySchedule")}
              </button>
            </>
          ) : (
            <>
              <button className="tp-btn primary" onClick={save}>
                {t("tp.add")}
              </button>
              {onDeleteTraining && (
                <button className="tp-btn danger" onClick={() => onDeleteTraining(build())}>
                  {t("tp.deleteLibrary")}
                </button>
              )}
            </>
          )}
          <button className="tp-btn" onClick={onClose}>
            {t("common.cancel")}
          </button>
        </div>
      </div>
    </div>
  );
}
