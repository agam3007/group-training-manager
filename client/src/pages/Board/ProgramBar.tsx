import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ClipboardList } from "lucide-react";
import type { ProgramWeekContext } from "@/shared/types/periodization";
import type { SessionOccurrence } from "@/shared/types";
import { getProgramContext } from "@/api/program";
import { useLang } from "@/i18n/LanguageContext";
import { toDateInput, addDays } from "./boardUtils";

export type SkeletonSlot = ProgramWeekContext["skeleton"][number];

const hours = (n: number) => (Math.round(n * 10) / 10).toString();

/** Planned length of the week's sessions: the workout's duration when it has one, else the session length. */
function plannedHours(sessions: SessionOccurrence[]): number {
  return sessions
    .filter((s) => s.status !== "cancelled")
    .reduce((sum, s) => {
      const minutes = s.plannedTraining?.duration || (new Date(s.endTime).getTime() - new Date(s.startTime).getTime()) / 60000;
      return sum + minutes / 60;
    }, 0);
}

/**
 * The season plan on top of the week (doc 18 step 5): "week 20 of 24 · Peak · target 16 h · planned on the
 * board 7.5 h · A race in 18 days". Read-only; the plan itself is edited in the training-plan screen.
 */
export default function ProgramBar({
  owner,
  weekStart,
  sessions,
  onSkeleton,
}: {
  owner: { type: "group" | "athlete"; id: string };
  weekStart: Date;
  sessions: SessionOccurrence[];
  /** the plan's empty slots of this week, for the board to draw as placeholders */
  onSkeleton?: (slots: SkeletonSlot[]) => void;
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
