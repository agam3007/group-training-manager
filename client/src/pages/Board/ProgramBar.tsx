import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ClipboardList } from "lucide-react";
import type { ProgramWeekContext } from "@/shared/types/periodization";
import { getProgramContext } from "@/api/program";
import { useLang } from "@/i18n/LanguageContext";
import { SPORT_ICON, toDateInput, addDays } from "./boardUtils";

export type SkeletonSlot = ProgramWeekContext["skeleton"][number];

const hours = (n: number) => (Math.round(n * 10) / 10).toString();

/**
 * The season plan on top of the week (doc 18 step 5): "week 20 of 24 · Peak · A race in 18 days". The week's target
 * goes to the load meter (WeekLoad) through `onTarget`. Read-only; the plan itself is edited in the training-plan screen.
 */
export default function ProgramBar({
  owner,
  weekStart,
  onSkeleton,
  onSelectWeek,
  onTarget,
  onDeload,
}: {
  owner: { type: "group" | "athlete"; id: string };
  weekStart: Date;
  /** the plan's empty slots of this week, for the board to draw as placeholders */
  onSkeleton?: (slots: SkeletonSlot[]) => void;
  /** a week of the season strip was clicked: YYYY-MM-DD of its Monday */
  onSelectWeek?: (monday: string) => void;
  /** this week's target volume (hours) from the plan, for the load meter; undefined = no target */
  onTarget?: (hours: number | undefined) => void;
  /** the sports with a deload this week (the plan's week settings), for the load meter */
  onDeload?: (sports: string[]) => void;
}) {
  const { t } = useLang();
  const navigate = useNavigate();
  const [contexts, setContexts] = useState<ProgramWeekContext[]>([]);
  const midWeek = toDateInput(addDays(weekStart, 3)); // a week that straddles two plan weeks counts for its middle

  useEffect(() => {
    let live = true;
    getProgramContext(owner.type, owner.id, midWeek)
      .then((c) => {
        if (!live) return;
        setContexts(c);
        onSkeleton?.(c.flatMap((x) => x.skeleton ?? []));
        const targets = c.map((x) => x.targetVolumeHours).filter((h): h is number => h !== undefined);
        onTarget?.(targets.length ? targets.reduce((a, b) => a + b, 0) : undefined);
        onDeload?.([...new Set(c.flatMap((x) => x.deloadSports ?? []))]);
      })
      .catch(() => {
        if (!live) return;
        setContexts([]); // optional: the board works without a plan
        onSkeleton?.([]);
        onTarget?.(undefined);
        onDeload?.([]);
      });
    return () => {
      live = false;
      onSkeleton?.([]);
      onTarget?.(undefined);
      onDeload?.([]);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [owner.type, owner.id, midWeek]);

  if (contexts.length === 0) return null;

  return (
    <>
      {contexts.map((c) => {
        return (
          <div className="bd-program" key={c.programId}>
            <div className="bd-program-main">
              <ClipboardList size={16} />
              <b>
                {t("plan.week")} {c.weekNumber}/{c.totalWeeks}
              </b>
              <span className="bd-program-phase">{c.phase}</span>
              {c.deload ? (
                <span className="bd-tag">↘ {t("plan.deload")}</span>
              ) : c.deloadSports?.length ? (
                <span className="bd-tag bd-deload">
                  ↘ {t("plan.deloadIn")} {c.deloadSports.map((sp) => `${SPORT_ICON[sp] ?? ""} ${t(`lib.sport.${sp}`)}`).join(" · ")}
                </span>
              ) : null}
              <span className="bd-program-name">
                {c.programName}
                {c.viaGroup ? ` · ${t("plan.viaGroup")}` : ""}
              </span>
              <button className="bd-link" onClick={() => navigate("/training-plans/calendar", { state: { programId: c.programId } })}>
                {t("plan.open")}
              </button>
            </div>
            {c.strip && c.strip.length > 1 && (
              <div className="bd-strip" role="list">
                {(() => {
                  const max = Math.max(1, ...c.strip.map((w) => w.targetVolumeHours ?? 0));
                  return c.strip.map((w) => (
                    <button
                      key={w.weekNumber}
                      role="listitem"
                      className={`bd-strip-week bd-strip-${w.state} ${w.weekNumber === c.weekNumber ? "sel" : ""}`}
                      onClick={() => onSelectWeek?.(w.monday)}
                      title={`${t("plan.week")} ${w.weekNumber} · ${w.phase}${w.targetVolumeHours ? ` · ${hours(w.targetVolumeHours)} ${t("plan.h")}` : ""}`}
                    >
                      <span className="bd-strip-tags">
                        {w.race && <b className={`bd-strip-race r${w.race}`}>{w.race}</b>}
                        {w.deload ? <i>↘</i> : w.deloadSports?.length ? <i title={w.deloadSports.map((sp) => t(`lib.sport.${sp}`)).join(", ")}>↘{w.deloadSports.map((sp) => SPORT_ICON[sp] ?? "").join("")}</i> : null}
                      </span>
                      <span className={`bd-strip-bar ph-${w.phase.toLowerCase()}`} style={{ height: 8 + Math.round(((w.targetVolumeHours ?? 0) / max) * 36) }} />
                      <span className="bd-strip-n">{w.weekNumber}</span>
                      <small>{t(`plan.state.${w.state}`)}</small>
                    </button>
                  ));
                })()}
              </div>
            )}
            {c.weekItems === 0 && (
              <div className="bd-strip-hint">
                {t("plan.noSkeleton").replace("{n}", String(c.weekNumber))}
                <button className="bd-link" onClick={() => navigate("/training-plans/calendar", { state: { programId: c.programId } })}>
                  {t("plan.defineSkeleton")}
                </button>
              </div>
            )}
            <div className="bd-program-stats">
              {c.anchors.map((a) => (
                <span key={a.id} className={`bd-program-anchor${a.priority === "A" ? " a" : ""}`}>
                  {a.priority ? `${a.priority} · ` : ""}
                  {a.title} · {a.daysLeft === 0 ? t("plan.today") : t("plan.inDays").replace("{n}", String(a.daysLeft))}
                </span>
              ))}
            </div>
          </div>
        );
      })}
    </>
  );
}
