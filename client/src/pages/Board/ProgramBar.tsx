import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ClipboardList } from "lucide-react";
import type { ProgramWeekContext } from "@/shared/types/periodization";
import type { SessionOccurrence } from "@/shared/types";
import { getProgramContext } from "@/api/program";
import { useLang } from "@/i18n/LanguageContext";
import { toDateInput, addDays } from "./boardUtils";
import { totalLoad } from "@/load/loadEngine";

export type SkeletonSlot = ProgramWeekContext["skeleton"][number];

const hours = (n: number) => (Math.round(n * 10) / 10).toString();

// the week's planned load comes from the load engine (today: hours), see load/loadEngine.ts
const plannedHours = totalLoad;

/**
 * The season plan on top of the week (doc 18 step 5): "week 20 of 24 · Peak · target 16 h · planned on the
 * board 7.5 h · A race in 18 days". Read-only; the plan itself is edited in the training-plan screen.
 */
export default function ProgramBar({
  owner,
  weekStart,
  sessions,
  onSkeleton,
  onSelectWeek,
}: {
  owner: { type: "group" | "athlete"; id: string };
  weekStart: Date;
  sessions: SessionOccurrence[];
  /** the plan's empty slots of this week, for the board to draw as placeholders */
  onSkeleton?: (slots: SkeletonSlot[]) => void;
  /** a week of the season strip was clicked: YYYY-MM-DD of its Monday */
  onSelectWeek?: (monday: string) => void;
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
      })
      .catch(() => {
        if (!live) return;
        setContexts([]); // optional: the board works without a plan
        onSkeleton?.([]);
      });
    return () => {
      live = false;
      onSkeleton?.([]);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [owner.type, owner.id, midWeek]);

  if (contexts.length === 0) return null;
  const planned = plannedHours(sessions);

  return (
    <>
      {contexts.map((c) => {
        const target = c.targetVolumeHours;
        const pct = target ? Math.min(100, Math.round((planned / target) * 100)) : 0;
        return (
          <div className="bd-program" key={c.programId}>
            <div className="bd-program-main">
              <ClipboardList size={16} />
              <b>
                {t("plan.week")} {c.weekNumber}/{c.totalWeeks}
              </b>
              <span className="bd-program-phase">{c.phase}</span>
              {c.deload && <span className="bd-tag">{t("plan.deload")}</span>}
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
                        {w.deload && <i>↘</i>}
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
              {target !== undefined && (
                <span className="bd-program-vol">
                  {t("plan.target")} {hours(target)} {t("plan.h")} · {t("plan.scheduled")} {hours(planned)} {t("plan.h")}
                  <i className="bd-program-bar">
                    <i style={{ width: `${pct}%` }} />
                  </i>
                </span>
              )}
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
