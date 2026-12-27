import { useMemo } from "react";
import type { Muscle, WorkoutStep } from "@/shared/types";
import { useLang } from "@/i18n/LanguageContext";
import { useExerciseCatalog } from "./catalog";
import BodyMap from "./BodyMap";
import { muscleWork, REGION_MUSCLES, regionsOf, shadeOf, workScore } from "./muscles";
import { useMapTip } from "./useMapTip";
import type { StrengthUi } from "./useStrengthUi";
import "./Strength.css";

const fmt = (n: number) => (n % 1 ? n.toFixed(1) : String(n));

/** The muscles the workout's exercises work: a heat map of sets per muscle, and the list under it. */
export default function MuscleMapCard({ steps, ui }: { steps: WorkoutStep[]; ui?: StrengthUi }) {
  const { t } = useLang();
  const { find } = useExerciseCatalog();
  const tip = useMapTip();
  const work = useMemo(() => muscleWork(steps, find), [steps, find]);
  const uiFocus = ui?.focus;
  const uiPulse = ui?.pulse;
  const focus = useMemo(() => (uiFocus ? regionsOf(uiFocus) : null), [uiFocus]);
  const pulse = useMemo(() => (uiPulse ? regionsOf(uiPulse.muscles) : null), [uiPulse]);
  const list = (Object.entries(work) as [Muscle, NonNullable<(typeof work)[Muscle]>][]).sort((a, b) => workScore(b[1]) - workScore(a[1]));
  const max = Math.max(1, ...list.map(([, w]) => w.primary + w.secondary));

  return (
    <div className="st-card">
      <div className="st-card-head">
        {t("gx.mapTitle")} <small>{t("gx.mapSub")}</small>
      </div>
      <BodyMap
        fill={(r) => shadeOf(Math.max(0, ...(REGION_MUSCLES[r] ?? []).map((m) => workScore(work[m]))))}
        focus={focus}
        pulse={pulse}
        pulseKey={ui?.pulse?.key}
        onPick={ui ? (r) => (tip.hide(), ui.requestPick((REGION_MUSCLES[r] ?? [])[0] ?? null)) : undefined}
        onHover={(r, e) => {
          if (!r || !e) return tip.hide();
          tip.show(
            e,
            <>
              {(REGION_MUSCLES[r] ?? []).map((m) => {
                const w = work[m];
                return (
                  <div key={m}>
                    <b>{t(`mus.${m}`)}</b> —{" "}
                    {w
                      ? [w.primary ? `${w.primary} ${t("gx.setsPrimary")}` : "", w.secondary ? `${w.secondary} ${t("gx.setsSecondary")}` : ""].filter(Boolean).join(" · ")
                      : t("gx.notWorked")}
                    {w && <div dir="ltr" className="st-tip-ex">{w.exercises.join(", ")}</div>}
                  </div>
                );
              })}
              {ui && <small className="st-tip-hint">{t("gx.mapClick")}</small>}
            </>
          );
        }}
      />
      <div className="st-legend">
        0 <i style={{ background: "var(--st-m0)" }} />
        <i style={{ background: "var(--st-m1)" }} />
        <i style={{ background: "var(--st-m2)" }} />
        <i style={{ background: "var(--st-m3)" }} />
        <i style={{ background: "var(--st-m4)" }} /> 10+
      </div>
      {list.length > 0 && (
        <div className="st-mlist">
          {list.map(([m, w]) => (
            <button
              key={m}
              type="button"
              className="st-mrow"
              title={`${t("gx.primary")} ${w.primary} · ${t("gx.secondary")} ${w.secondary}`}
              onMouseEnter={() => ui?.setFocus([m])}
              onMouseLeave={() => ui?.setFocus(null)}
              onClick={() => ui?.requestPick(m)}
            >
              <span>{t(`mus.${m}`)}</span>
              <span className="st-mbar">
                <i style={{ width: `${(w.primary / max) * 100}%`, background: "var(--st-m3)" }} />
                <i style={{ width: `${(w.secondary / max) * 100}%`, background: "var(--st-m1)" }} />
              </span>
              <small>{fmt(workScore(w))}</small>
            </button>
          ))}
        </div>
      )}
      {tip.node}
    </div>
  );
}
