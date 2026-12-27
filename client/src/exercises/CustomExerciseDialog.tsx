import { useState } from "react";
import type { Exercise, Muscle } from "@/shared/types";
import { EQUIPMENT_LIST, MUSCLE_LIST } from "@/shared/types";
import { useLang } from "@/i18n/LanguageContext";
import { addCustomExercise } from "./catalog";
import { REGION_MUSCLES } from "./muscles";
import BodyMap from "./BodyMap";
import { useMapTip } from "./useMapTip";

interface Props {
  name: string;
  onClose: () => void;
  onSaved: (e: Exercise) => void;
}

/** An exercise of the organisation: name, equipment, reps or time, and the muscles it works (primary / secondary). */
export default function CustomExerciseDialog({ name: startName, onClose, onSaved }: Props) {
  const { t } = useLang();
  const [name, setName] = useState(startName);
  const [equipment, setEquipment] = useState("other");
  const [timed, setTimed] = useState(false);
  const [roles, setRoles] = useState<Partial<Record<Muscle, "p" | "s">>>({});
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(false);
  const tip = useMapTip();

  // one click = primary, a second = secondary, a third = off
  const cycle = (m: Muscle) =>
    setRoles((r) => {
      const next = { ...r };
      if (!r[m]) next[m] = "p";
      else if (r[m] === "p") next[m] = "s";
      else delete next[m];
      return next;
    });
  const primary = MUSCLE_LIST.filter((m) => roles[m] === "p");
  const secondary = MUSCLE_LIST.filter((m) => roles[m] === "s");
  const canSave = !!name.trim() && primary.length > 0 && !saving;

  const save = async () => {
    setSaving(true);
    setError(false);
    try {
      onSaved(await addCustomExercise({ name: name.trim(), equipment, primary, secondary, timed, custom: true }));
    } catch {
      setError(true);
      setSaving(false);
    }
  };

  return (
    <div className="st-ov" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="st-pk st-cu" role="dialog" aria-label={t("gx.customTitle")}>
        <div className="st-pk-head">
          <h3>{t("gx.customTitle")}</h3>
          <button className="st-x" onClick={onClose} aria-label={t("board.close")}>
            ✕
          </button>
        </div>
        <div className="st-cu-body">
          <div>
            <label className="st-field">
              {t("gx.customName")}
              <input className="st-input" dir="auto" autoFocus value={name} placeholder="Sled Push" onChange={(e) => setName(e.target.value)} />
            </label>
            <label className="st-field">
              {t("gx.equipment")}
              <select className="st-input" value={equipment} onChange={(e) => setEquipment(e.target.value)}>
                {EQUIPMENT_LIST.map((k) => (
                  <option key={k} value={k}>
                    {t(`eq.${k}`)}
                  </option>
                ))}
              </select>
            </label>
            <label className="st-field">
              {t("gx.customMode")}
              <select className="st-input" value={timed ? "time" : "reps"} onChange={(e) => setTimed(e.target.value === "time")}>
                <option value="reps">{t("gx.reps")}</option>
                <option value="time">{t("gx.time")}</option>
              </select>
            </label>
            <div className="st-field">{t("gx.muscles")}</div>
            <div className="st-chips">
              {MUSCLE_LIST.map((m) => (
                <button key={m} className={`st-chip${roles[m] === "p" ? " p" : roles[m] === "s" ? " s" : ""}`} onClick={() => cycle(m)}>
                  {t(`mus.${m}`)}
                </button>
              ))}
            </div>
            <div className="st-hint">{t("gx.customHint")}</div>
          </div>
          <div>
            <BodyMap
              height={210}
              fill={(r) => {
                const rs = (REGION_MUSCLES[r] ?? []).map((m) => roles[m]);
                return rs.includes("p") ? "var(--st-m3)" : rs.includes("s") ? "var(--st-m1)" : undefined;
              }}
              onPick={(r) => {
                const ms = REGION_MUSCLES[r] ?? [];
                // the upper back holds lats and middle back: a click moves along them (the chips pick exactly)
                const on = ms.find((m) => roles[m]);
                cycle(on ?? ms[0]);
              }}
              onHover={(r, e) =>
                r && e
                  ? tip.show(
                      e,
                      (REGION_MUSCLES[r] ?? []).map((m) => (
                        <div key={m}>
                          <b>{t(`mus.${m}`)}</b>
                          {roles[m] === "p" ? ` — ${t("gx.primary")}` : roles[m] === "s" ? ` — ${t("gx.secondary")}` : ""}
                        </div>
                      ))
                    )
                  : tip.hide()
              }
            />
          </div>
        </div>
        <div className="st-pk-foot">
          <small className={error ? "st-err" : ""}>{error ? t("gx.saveFailed") : t("gx.customFoot")}</small>
          <button className="st-btn" onClick={onClose}>
            {t("common.cancel")}
          </button>
          <button className="st-btn primary" disabled={!canSave} onClick={save}>
            {t("gx.customSave")}
          </button>
        </div>
      </div>
      {tip.node}
    </div>
  );
}
