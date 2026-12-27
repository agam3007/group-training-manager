import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { Exercise, LoadUnit, WorkoutStep } from "@/shared/types";
import { useLang } from "@/i18n/LanguageContext";
import { useExerciseCatalog } from "./catalog";
import { clockText, exerciseKeys, limbOf, newExerciseStep, restText } from "./strengthText";
import ExercisePicker from "./ExercisePicker";
import type { StrengthUi } from "./useStrengthUi";
import "./Strength.css";

const LOAD_UNITS: LoadUnit[] = ["kg", "pct1rm", "rpe", "rir", "bw"];

interface Props {
  steps: WorkoutStep[];
  setSteps: (next: WorkoutStep[] | ((prev: WorkoutStep[]) => WorkoutStep[])) => void;
  ui?: StrengthUi;
  /** this table answers the map's "show exercises of this muscle" (the active segment) */
  takesPick?: boolean;
  /** a smaller table without the add hint (the session window) */
  compact?: boolean;
  readOnly?: boolean;
}

/** The exercise table of a gym workout: exercise, sets, reps or time, load, rest, note; supersets share a letter. */
export default function StrengthTable({ steps, setSteps, ui, takesPick, compact, readOnly }: Props) {
  const { t } = useLang();
  const { find } = useExerciseCatalog();
  const [picker, setPicker] = useState<{ muscle: Exercise["primary"][number] | null; swap?: string } | null>(null);
  const [menu, setMenu] = useState<string | null>(null);
  const keys = exerciseKeys(steps);
  // the map asked for a muscle's exercises: the active table opens its picker on it
  const [seenPick, setSeenPick] = useState(ui?.pick?.key);
  if (ui?.pick && ui.pick.key !== seenPick) {
    setSeenPick(ui.pick.key);
    if (takesPick) setPicker({ muscle: ui.pick.muscle });
  }

  const update = (id: string, patch: Partial<WorkoutStep>) => setSteps((prev) => prev.map((s) => (s.id === id ? { ...s, ...patch } : s)));
  const muscles = (s: WorkoutStep) => {
    const e = find(s.exercise?.id);
    return e ? [...e.primary, ...e.secondary] : [];
  };

  const add = (e: Exercise) => {
    if (picker?.swap) {
      const id = picker.swap;
      const cur = steps.find((x) => x.id === id);
      update(id, { exercise: { id: e.id, name: e.name }, single: cur?.single ? limbOf(e) : undefined });
      setPicker(null);
    } else {
      setSteps((prev) => [...prev, newExerciseStep(e, prev[prev.length - 1]?.setType)]);
    }
    ui?.flash([...e.primary, ...e.secondary]);
  };

  const act = (i: number, a: string) => {
    const s = steps[i];
    setMenu(null);
    if (a === "swap") return setPicker({ muscle: find(s.exercise?.id)?.primary[0] ?? null, swap: s.id });
    setSteps((prev) => {
      const next = [...prev];
      const j = next.findIndex((x) => x.id === s.id);
      if (j < 0) return prev;
      if (a === "up" && j > 0) [next[j - 1], next[j]] = [next[j], next[j - 1]];
      if (a === "down" && j < next.length - 1) [next[j + 1], next[j]] = [next[j], next[j + 1]];
      if (a === "dup") next.splice(j + 1, 0, { ...s, id: crypto.randomUUID(), superset: undefined });
      if (a === "del") next.splice(j, 1);
      if (a === "link") {
        const nx = next[j + 1];
        if (!nx) return prev;
        if (s.superset && nx.superset === s.superset) {
          // break the superset after this row
          const g = crypto.randomUUID();
          for (let k = j + 1; k < next.length && next[k].superset === s.superset; k++) next[k] = { ...next[k], superset: g };
        } else {
          const g = s.superset ?? nx.superset ?? crypto.randomUUID();
          next[j] = { ...s, superset: g };
          next[j + 1] = { ...nx, superset: g };
        }
      }
      // a superset of one is no superset
      return next.map((x, k) =>
        x.superset && next[k - 1]?.superset !== x.superset && next[k + 1]?.superset !== x.superset ? { ...x, superset: undefined } : x
      );
    });
  };

  return (
    <div className={`st-table${compact ? " compact" : ""}`} onMouseLeave={() => ui?.setFocus(null)}>
      <div className="st-th">
        <span />
        <span>{t("gx.exercise")}</span>
        <span>{t("gx.sets")}</span>
        <span>{t("gx.repsTime")}</span>
        <span>{t("gx.load")}</span>
        <span>{t("gx.rest")}</span>
        <span />
      </div>
      {steps.length === 0 && <div className="st-empty">{t("gx.empty")}</div>}
      {steps.map((s, i) => {
        const e = find(s.exercise?.id);
        const inSS = !!s.superset && (steps[i - 1]?.superset === s.superset || steps[i + 1]?.superset === s.superset);
        const first = inSS && steps[i - 1]?.superset !== s.superset;
        const goOn = inSS && steps[i + 1]?.superset === s.superset;
        const unit = s.load?.unit ?? "kg";
        return (
          <div
            key={s.id}
            className={`st-tr${inSS ? " in-ss" : ""}${first ? " ss-first" : ""}`}
            onMouseEnter={() => ui?.setFocus(muscles(s))}
          >
            <span className="st-key">{keys[i]}</span>
            <div className="st-name">
              <b dir="ltr" title={s.exercise?.name}>
                {s.exercise?.name || "—"}
              </b>
              <div className="st-tags">
                {e?.primary.map((m) => (
                  <span key={m} className="st-tag p">
                    {t(`mus.${m}`)}
                  </span>
                ))}
                {e?.secondary.map((m) => (
                  <span key={m} className="st-tag">
                    {t(`mus.${m}`)}
                  </span>
                ))}
                {(!readOnly || s.single) && (
                  <button
                    type="button"
                    className={`st-side${s.single ? " on" : ""}`}
                    disabled={readOnly}
                    title={t("gx.sideHint")}
                    onClick={() => update(s.id, { single: s.single ? undefined : limbOf(e) })}
                  >
                    {t(`gx.${s.single ? "one" : "two"}.${s.single ?? limbOf(e)}`)}
                  </button>
                )}
                {e?.custom && <span className="st-tag mine">{t("gx.mine")}</span>}
                {!e && s.exercise && (
                  <span className="st-tag warn" title={t("gx.unknownHint")}>
                    {t("gx.unknown")}
                  </span>
                )}
              </div>
              {!readOnly ? (
                <Field className="st-note" value={s.notes ?? ""} placeholder={t("gx.notePh")} onCommit={(v) => update(s.id, { notes: v || undefined })} />
              ) : (
                s.notes && <span className="st-note">{s.notes}</span>
              )}
            </div>
            <Field
              className="st-num"
              value={s.sets ? String(s.sets) : ""}
              inputMode="numeric"
              readOnly={readOnly}
              title={t("gx.arrowsHint")}
              onStep={stepSets}
              onCommit={(v) => update(s.id, { sets: Math.max(1, Math.min(99, parseInt(v) || 1)) })}
            />
            <div className="st-pair">
              <Field
                className="st-num"
                value={s.mode === "time" ? clockText(s.duration ?? 0) : s.reps != null ? `${s.reps}${s.repsMax ? `-${s.repsMax}` : ""}` : ""}
                title={`${s.mode === "time" ? t("gx.timeHint") : t("gx.repsHint")}${s.single ? ` (${t("gx.perSide")})` : ""}\n${t("gx.arrowsHint")}`}
                readOnly={readOnly}
                onStep={s.mode === "time" ? stepTime : stepReps}
                onCommit={(v) => update(s.id, s.mode === "time" ? { duration: parseClock(v) } : parseReps(v))}
              />
              <button
                type="button"
                className="st-tgl"
                disabled={readOnly}
                title={s.mode === "time" ? t("gx.toReps") : t("gx.toTime")}
                onClick={() =>
                  update(
                    s.id,
                    s.mode === "time"
                      ? { mode: "reps", reps: 10, repsMax: undefined, duration: undefined, unit: undefined }
                      : { mode: "time", duration: 0.5, unit: "min", reps: undefined, repsMax: undefined }
                  )
                }
              >
                {s.mode === "time" ? "⏱" : "×"}
              </button>
            </div>
            <div className="st-pair">
              {unit !== "bw" && (
                <Field
                  className="st-num"
                  value={s.load?.value != null ? String(s.load.value) : ""}
                  placeholder="—"
                  inputMode="decimal"
                  readOnly={readOnly}
                  title={t("gx.arrowsHint")}
                  onStep={(v, d, big) => stepLoad(unit, v, d, big)}
                  onCommit={(v) => {
                    const n = parseFloat(v.replace(",", "."));
                    update(s.id, { load: { unit, value: Number.isFinite(n) && n >= 0 ? n : undefined } });
                  }}
                />
              )}
              <select
                className="st-unit"
                value={unit}
                disabled={readOnly}
                aria-label={t("gx.load")}
                onChange={(ev) => {
                  const u = ev.target.value as LoadUnit;
                  update(s.id, { load: { unit: u, value: u === "bw" ? undefined : s.load?.unit === u ? s.load.value : undefined } });
                }}
              >
                {LOAD_UNITS.map((u) => (
                  <option key={u} value={u}>
                    {t(`gx.unit.${u}`)}
                  </option>
                ))}
              </select>
            </div>
            <div className="st-pair">
              {goOn ? (
                <span className="st-tag" title={t("gx.ssNextHint")}>
                  {t("gx.ssNext")}
                </span>
              ) : (
                <Field
                  className="st-num"
                  value={s.rest ? restText(s.rest) : "0"}
                  title={`${t("gx.restHint")}\n${t("gx.arrowsHint")}`}
                  readOnly={readOnly}
                  onStep={stepRest}
                  onCommit={(v) => update(s.id, { rest: parseClock(v) * 60 || undefined })}
                />
              )}
            </div>
            {!readOnly ? (
              <span className="st-menu-wrap">
                <button type="button" className="st-rowmenu" aria-label={t("gx.more")} onClick={() => setMenu(menu === s.id ? null : s.id)}>
                  ⋮
                </button>
                {menu === s.id && (
                  <RowMenu onClose={() => setMenu(null)}>
                    {i < steps.length - 1 && (
                      <button onClick={() => act(i, "link")}>🔗 {s.superset && steps[i + 1]?.superset === s.superset ? t("gx.unlink") : t("gx.link")}</button>
                    )}
                    {i > 0 && <button onClick={() => act(i, "up")}>↑ {t("gx.up")}</button>}
                    {i < steps.length - 1 && <button onClick={() => act(i, "down")}>↓ {t("gx.down")}</button>}
                    <button onClick={() => act(i, "dup")}>⧉ {t("gx.dup")}</button>
                    <button onClick={() => act(i, "swap")}>⇄ {t("gx.swap")}</button>
                    <button className="danger" onClick={() => act(i, "del")}>
                      🗑 {t("gx.del")}
                    </button>
                  </RowMenu>
                )}
              </span>
            ) : (
              <span />
            )}
          </div>
        );
      })}
      {!readOnly && (
        <div className="st-add">
          <button type="button" onClick={() => setPicker({ muscle: null })}>
            + {t("gx.add")}
          </button>
          {!compact && ui && <small>{t("gx.addHint")}</small>}
        </div>
      )}
      {picker &&
        createPortal(
          <ExercisePicker
            key={`${picker.muscle}-${picker.swap}`}
            muscle={picker.muscle}
            swap={!!picker.swap}
            onAdd={add}
            onClose={() => setPicker(null)}
          />,
          document.body
        )}
    </div>
  );
}

// ---- ↑ / ↓ on the numbers (Shift = bigger step) ----
const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));
const num = (n: number) => String(Math.round(n * 10) / 10);
const stepSets = (v: string, d: 1 | -1, big: boolean) => String(clamp((parseInt(v) || 0) + d * (big ? 2 : 1), 1, 99));
/** a range moves as a whole: 8-10 → 9-11 */
function stepReps(v: string, d: 1 | -1, big: boolean): string {
  const m = v.match(/(\d+)\s*(?:[-–]\s*(\d+))?/);
  const k = d * (big ? 5 : 1);
  if (!m) return d > 0 ? "10" : "1";
  const lo = clamp(+m[1] + k, 1, 999);
  return m[2] ? `${lo}-${clamp(+m[2] + k, lo + 1, 999)}` : String(lo);
}
/** time of a set: 5 s steps (15 with Shift), at least 5 s */
const stepTime = (v: string, d: 1 | -1, big: boolean) => {
  const sec = clamp(Math.round((parseClock(v) * 60) / 5) * 5 + d * (big ? 15 : 5), 5, 3600);
  return clockText(sec / 60);
};
/** rest: 15 s steps (a minute with Shift) */
const stepRest = (v: string, d: 1 | -1, big: boolean) => {
  const sec = clamp(Math.round((parseClock(v) * 60) / 15) * 15 + d * (big ? 60 : 15), 0, 3600);
  return sec ? restText(sec) : "0";
};
/** kg by 2.5, % by 5, RPE by ½, RIR by 1; an empty field starts at a usual value */
const LOAD_STEPS: Record<LoadUnit, { step: number; big: number; min: number; max: number; start: number }> = {
  kg: { step: 2.5, big: 10, min: 0, max: 500, start: 20 },
  pct1rm: { step: 5, big: 10, min: 0, max: 150, start: 70 },
  rpe: { step: 0.5, big: 1, min: 1, max: 10, start: 7 },
  rir: { step: 1, big: 2, min: 0, max: 10, start: 2 },
  bw: { step: 2.5, big: 10, min: 0, max: 200, start: 0 },
};
function stepLoad(unit: LoadUnit, v: string, d: 1 | -1, big: boolean): string {
  const c = LOAD_STEPS[unit];
  const n = parseFloat(v.replace(",", "."));
  if (!Number.isFinite(n)) return num(c.start);
  return num(clamp(n + d * (big ? c.big : c.step), c.min, c.max));
}

/** "8" → 8 reps, "8-10" → 8 to 10 */
function parseReps(v: string): Partial<WorkoutStep> {
  const m = v.match(/(\d+)\s*(?:[-–]\s*(\d+))?/);
  if (!m) return { reps: undefined, repsMax: undefined };
  const lo = +m[1];
  const hi = m[2] ? +m[2] : undefined;
  return { reps: lo, repsMax: hi && hi > lo ? hi : undefined };
}

/** minutes of "1:30" (1.5), "45" (45 s) or "2m" / "2 min" (2) */
function parseClock(v: string): number {
  const s = v.trim().replace(/[''"״]/g, "");
  let m: RegExpMatchArray | null;
  if ((m = s.match(/^(\d+):(\d{1,2})$/))) return +m[1] + +m[2] / 60;
  if ((m = s.match(/^(\d+(?:\.\d+)?)\s*(m|min|דק)/i))) return +m[1];
  if ((m = s.match(/^(\d+(?:\.\d+)?)/))) return +m[1] / 60;
  return 0;
}

/** an input that keeps what is typed and reports it on blur / Enter; follows the value when it changes outside */
function Field({
  value,
  onCommit,
  onStep,
  className,
  readOnly,
  ...rest
}: {
  value: string;
  onCommit: (v: string) => void;
  /** ↑ / ↓ (Shift = a bigger step): the next value, saved at once */
  onStep?: (v: string, dir: 1 | -1, big: boolean) => string;
} & Omit<React.InputHTMLAttributes<HTMLInputElement>, "value" | "onChange">) {
  const [draft, setDraft] = useState(value);
  const [shown, setShown] = useState(value);
  if (shown !== value) {
    setShown(value);
    setDraft(value);
  }
  return (
    <input
      {...rest}
      className={className}
      readOnly={readOnly}
      value={draft}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => draft !== value && onCommit(draft.trim())}
      onKeyDown={(e) => {
        if (e.key === "Enter") e.currentTarget.blur();
        if (onStep && !readOnly && (e.key === "ArrowUp" || e.key === "ArrowDown")) {
          e.preventDefault();
          const next = onStep(draft, e.key === "ArrowUp" ? 1 : -1, e.shiftKey);
          setDraft(next);
          if (next !== value) onCommit(next);
        }
      }}
    />
  );
}

function RowMenu({ children, onClose }: { children: React.ReactNode; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const away = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && onClose();
    const esc = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    // from the next tick: the click that opened the menu must not close it
    const id = setTimeout(() => document.addEventListener("mousedown", away));
    document.addEventListener("keydown", esc);
    return () => {
      clearTimeout(id);
      document.removeEventListener("mousedown", away);
      document.removeEventListener("keydown", esc);
    };
  }, [onClose]);
  return (
    <div className="st-menu" ref={ref}>
      {children}
    </div>
  );
}
