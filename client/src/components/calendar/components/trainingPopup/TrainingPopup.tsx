import type { Training, TrainingType, WorkoutStep, SetType, EnduranceSet } from "@/shared/types";
import { useState, useMemo } from "react";
import { useLang } from "@/i18n/LanguageContext";

import {
  WorkoutVisualizer,
  WorkoutTextEditor,
  SportMetricSelector,
  BlockTools,
} from "./components";
import { BLOCK_KINDS } from "./components/blockTools";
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

type PopupMode = "normal" | "libraryNew" | "libraryEdit" | "calendarSchedule";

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
  /** Block kind picker in the header (library block create/edit). "" = decide from the content when saving. */
  blockKind?: string;
  onBlockKindChange?: (kind: string) => void;
  onUpdateExisting?: (training: Training) => void;
  onDeleteTraining?: (training: Training) => void | Promise<void>;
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
  blockKind,
  onBlockKindChange,
  onUpdateExisting,
  onDeleteTraining,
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
  const addSegment = (sport: TrainingType) => {
    setSegments((prev) => [...prev, { id: crypto.randomUUID(), sport, steps: [] }]);
    setActiveSeg(segments.length);
  };
  const removeSegment = (id: string) => {
    setSegments((prev) => (prev.length > 1 ? prev.filter((s) => s.id !== id) : prev));
    setActiveSeg(0);
  };
  const [notes, setNotes] = useState(training.notes || "");
  const [goal, setGoal] = useState(training.goal || "");
  const [skills, setSkills] = useState(training.skills || "");
  const [emphasis, setEmphasis] = useState(training.emphasis || "");
  const [successCriteria, setSuccessCriteria] = useState(training.successCriteria || "");
  const [editingTitle, setEditingTitle] = useState(false);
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
    setSkills((c) => merge(c, b.skills));
    setEmphasis((c) => merge(c, b.emphasis));
    setSuccessCriteria((c) => merge(c, b.successCriteria));
  };

  // ========================
  // 🎯 CALCULATION LOGIC
  // ========================

  function calculateSummary(steps: WorkoutStep[]) {
    let totalDistance = 0;
    let totalDuration = 0;
    const zones: Record<string, number> = {};

    steps.forEach((step) => {
      if (!("mode" in step)) return;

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
    creationDate: training.creationDate,
    id: training.id,
  });

  const save = () => {
    if (isGroupSchedule && onSaveOneTime) return;
    
    onSave(buildUpdatedTraining());
    onClose();
  };

  return (
    <div className="popup" onClick={onClose}>
      <div className="training-popup" onClick={(e) => e.stopPropagation()}>
        
        {/* HEADER */}
        <div className="training-header">
          <div className="training-title-edit">
            {!editingTitle ? (
              <h2 onClick={() => setEditingTitle(true)} className="training-title-text">
                {title || "New Training"}
              </h2>
            ) : (
              <input
                autoFocus
                className="training-title-input"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                onBlur={() => setEditingTitle(false)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") setEditingTitle(false);
                }}
              />
            )}
          </div>
          {onBlockKindChange && (
            <select className="tp-kind" value={blockKind ?? ""} onChange={(e) => onBlockKindChange(e.target.value)} aria-label={t("blk.type")}>
              <option value="">{t("blk.kindAuto")}</option>
              {BLOCK_KINDS.map((k) => (
                <option key={k} value={k}>
                  {t(`blk.kind.${k}`)}
                </option>
              ))}
            </select>
          )}
          <button className="close-btn" onClick={onClose}>✕</button>
        </div>

        {/* SPORT TYPE & METRICS */}

        {/* WORKOUT INTERFACE WORKSPACE */}
        <div className="training-workspace">
          
          {/* TWO-COLUMN LAYOUT (Text Editor Left / Stats Right) */}
          <div className="training-body" style={{ display: "flex", gap: "20px" }}>
            
            {/* LEFT: TEXT EDITOR PANEL */}
            <div className="training-left" style={{ flex: 1 }} onDragOver={handleDragOver} onDrop={handleDrop}>
              {segments.map((s, i) => (
                <div key={s.id} className={`tp-segment${i === activeSeg ? " active" : ""}`} onClick={() => setActiveSeg(i)}>
                  <div className="tp-segment-head">
                    <SportMetricSelector sport={s.sport} onSportChange={(sp) => setSegSport(s.id, sp)} metrics={metrics} onMetricsChange={setMetrics} />
                    {segments.length > 1 && (
                      <button className="tp-segment-remove" onClick={() => removeSegment(s.id)} title="Remove segment">
                        ✕
                      </button>
                    )}
                  </div>
                  <WorkoutTextEditor steps={s.steps} setSteps={(next: any) => setSegSteps(s.id, next)} sport={s.sport} />
                  <BlockTools
                    steps={s.steps}
                    sport={s.sport}
                    title={title}
                    onInsert={(add, atStart, block) => {
                      setSegSteps(s.id, (prev) => (atStart ? [...add, ...prev] : [...prev, ...add]));
                      addPlanFrom(block);
                    }}
                  />
                </div>
              ))}
              <div className="tp-add-segment">
                <span>Add segment:</span>
                {(["swim", "bike", "run"] as TrainingType[]).map((sp) => (
                  <button key={sp} onClick={() => addSegment(sp)}>
                    {sp === "swim" ? "🏊" : sp === "bike" ? "🚴" : "🏃"}
                  </button>
                ))}
              </div>
            </div>

            {/* RIGHT: REAL-TIME DATA STATS PANEL */}
            <div className="training-stats-panel" style={{ width: "320px", display: "flex", flexDirection: "column", gap: "20px" }}>
              
              {/* PRIMARY HIGH-LEVEL STATS */}
              <div className="stats" style={{ display: "flex", justifyContent: "space-between" }}>
                <div>
                  <b>{summary.totalDistance > 0 ? `${summary.totalDistance.toFixed(2)} km` : "-"}</b>
                  <span>Distance</span>
                </div>
                <div>
                  <b>{formatTime(summary.totalDuration)}</b>
                  <span>Time</span>
                </div>
                <div>
                  <b>{Object.keys(summary.zonePercentages).length}</b>
                  <span>Zones</span>
                </div>
              </div>

              {/* INTENSITY ZONE BREAKDOWNS */}
              <div className="zones-section">
                <span className="zones-title">Intensity Distribution</span>
                {Object.entries(summary.zonePercentages).map(([zone, percent]) => (
                  <div key={zone} className="zone-row">
                    <div className="zone-label">{zone}</div>
                    <div className="zone-bar">
                      <div className="zone-fill" style={{ width: `${percent}%` }} />
                    </div>
                    <div className="zone-percent">{percent.toFixed(1)}%</div>
                  </div>
                ))}
              </div>

              {/* COACHING PLAN: goal, skills, emphasis, success criteria */}
              <div className="section tp-coaching">
                <label>{t("coach.title")}</label>
                {([
                  ["goal", goal, setGoal],
                  ["skills", skills, setSkills],
                  ["emphasis", emphasis, setEmphasis],
                  ["success", successCriteria, setSuccessCriteria],
                ] as const).map(([k, value, set]) => (
                  <div key={k} className="tp-coaching-field">
                    <span>{t(`coach.${k}`)}</span>
                    <textarea
                      className="input notes-textarea"
                      placeholder={t(`coach.${k}.hint`)}
                      value={value}
                      onChange={(e) => set(e.target.value)}
                      rows={2}
                    />
                  </div>
                ))}
              </div>

              {/* COACH EXTRA CONTEXT NOTES */}
              <div className="section">
                <label>Description</label>
                <textarea
                  className="input notes-textarea"
                  placeholder="Add a short workout description..."
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  rows={2}
                />
              </div>

              <div className="section">
                <label>Notes</label>
                <textarea
                  className="input notes-textarea"
                  placeholder="Add any additional notes for this workout..."
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  rows={3}
                />
              </div>

            </div>
          </div>

          {/* BOTTOM: DATA VISUALIZATION GRAPHICS ACCORDION */}
          <div className="training-visualization" style={{ marginTop: "20px", width: "100%" }}>
            {segments.map((s) => (
              <WorkoutVisualizer
                key={s.id}
                steps={s.steps}
                sport={s.sport}
                totalDuration={summary.totalDuration}
                onDropPreset={(t: SetType, idx: number) => insertPresetAt(s.id, t, idx)}
              />
            ))}
          </div>

        </div>
        
        {/* FOOTER ACTIONS */}
        <div className="training-footer">
          <button className="cancel-btn" onClick={onClose}>Cancel</button>

          {mode === "libraryNew" ? (
            <>
              {onSaveAsBlock && (
                <button className="cancel-btn" onClick={() => onSaveAsBlock(buildUpdatedTraining())} disabled={steps.length === 0}>
                  {t("blk.saveAs")}
                </button>
              )}
              <button className="save-btn" onClick={() => onSave(buildUpdatedTraining())}>
                Save to Library
              </button>
            </>
          ) : mode === "libraryEdit" && onBlockKindChange ? (
            <button className="save-btn" onClick={() => onUpdateExisting?.(buildUpdatedTraining())}>
              {t("blk.saveBlock")}
            </button>
          ) : mode === "libraryEdit" ? (
            <>
              {onDeleteTraining && (
                <button
                  className="save-btn danger"
                  onClick={() => onDeleteTraining(buildUpdatedTraining())}
                >
                  Delete From Library
                </button>
              )}
              <button 
                className="save-btn secondary" 
                onClick={() => onSaveAsNew?.(buildUpdatedTraining())}
              >
                Save as New Training
              </button>
              <button 
                className="save-btn" 
                onClick={() => onUpdateExisting?.(buildUpdatedTraining())}
              >
                Update Existing
              </button>
            </>
          ) : mode === "calendarSchedule" ? (
            <>
              {onDeleteTraining && (
                <button
                  className="save-btn danger"
                  onClick={() => onDeleteTraining(buildUpdatedTraining())}
                >
                  Remove From Calendar
                </button>
              )}
              <button 
                className="save-btn secondary" 
                onClick={() => onSaveLibrary?.(buildUpdatedTraining())}
              >
                Schedule & Save to Library
              </button>
              <button 
                className="save-btn" 
                onClick={() => onSaveOneTime?.(buildUpdatedTraining())}
              >
                Schedule One-time
              </button>
            </>
          ) : isGroupSchedule && onSaveOneTime && onSaveLibrary ? (
            <>
              <button 
                className="save-btn secondary" 
                onClick={() => onSaveLibrary(buildUpdatedTraining())}
              >
                Save to Library & Schedule
              </button>
              <button 
                className="save-btn" 
                onClick={() => onSaveOneTime(buildUpdatedTraining())}
              >
                Save & Schedule (One-time)
              </button>
            </>
          ) : (
            <>
              {onDeleteTraining && (
                <button
                  className="save-btn danger"
                  onClick={() => onDeleteTraining(buildUpdatedTraining())}
                >
                  Delete From Library
                </button>
              )}
              <button className="save-btn" onClick={save}>Add</button>
            </>
          )}
        </div>

      </div>
    </div>
  );
}