import { Spinner } from "@/components/shared/Spinner";
import { useEffect, useState } from "react";
import { Flag, X } from "lucide-react";
import type { GoalEvent, GoalParticipant } from "@/shared/types";
import { getGoalAthletes, saveGoalAthletePlan } from "@/api/goals";
import GoalActionModal from "@/components/athletes/goalActionModal/GoalActionModal";
import { useLang } from "@/i18n/LanguageContext";
// uses the board's dialog styles (bd-*), loaded globally with the app

const filled = (o?: Record<string, string>) => !!o && Object.values(o).some((v) => v && v.trim());

/**
 * Race / goal planning is individual: every athlete the goal applies to has their own plan and review.
 * Opens one athlete's plan or review in the shared GoalActionModal.
 */
export function GoalAthletesDialog({ goal, onClose }: { goal: GoalEvent; onClose: () => void }) {
  const { t } = useLang();
  const [people, setPeople] = useState<GoalParticipant[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useState<{ p: GoalParticipant; mode: "plan" | "review" } | null>(null);

  const load = () =>
    getGoalAthletes(goal.id)
      .then(setPeople)
      .catch(() => setFailed(true));
  useEffect(() => {
    load();
  }, [goal.id]);

  const past = goal.date < new Date().toISOString().slice(0, 10);

  // one popup at a time: while a plan / review is open, the list is not shown
  if (open) {
    return (
      <GoalActionModal
        goal={{ ...goal, plan: open.p.plan, review: open.p.review, title: `${goal.title} · ${open.p.athleteName}` }}
        mode={open.mode}
        onClose={() => setOpen(null)}
        onSave={async (_id, data) => {
          await saveGoalAthletePlan(goal.id, open.p.athleteId, open.mode === "plan" ? { plan: data } : { review: data });
          setOpen(null);
          load();
        }}
      />
    );
  }

  return (
    <div className="bd-overlay" onMouseDown={onClose}>
      <div className="bd-dialog" onMouseDown={(e) => e.stopPropagation()} role="dialog" aria-modal="true">
        <div className="bd-dlg-head">
          <Flag size={20} className="bd-dlg-icon" />
          <div className="bd-dlg-title">
            {t("goal.planFor")} — {goal.title}
          </div>
          <button className="bd-icon-btn" onClick={onClose} aria-label={t("board.close")}>
            <X size={16} />
          </button>
        </div>
        <div className="bd-dlg-sub">{t("goal.individualHint")}</div>

        {failed && <div className="bd-error">{t("board.error")}</div>}
        {people === null && !failed && <div className="bd-adapt-empty"><Spinner inline size={18} label={t("common.loading")} /></div>}
        {people?.length === 0 && <div className="bd-adapt-empty">{t("goal.noAthletes")}</div>}
        {people?.map((p) => (
          <div className="bd-adapt-row" key={p.athleteId}>
            <span className="bd-adapt-name">{p.athleteName}</span>
            <span className={`bd-chip ${filled(p.plan) ? "bd-chip-ok" : "bd-chip-dim"}`}>{filled(p.plan) ? t("goal.hasPlan") : t("goal.noPlan")}</span>
            {filled(p.review) && <span className="bd-chip bd-chip-info">{t("goal.hasReview")}</span>}
            <button className="bd-link" onClick={() => setOpen({ p, mode: "plan" })}>
              {t("ap.plan")}
            </button>
            {past && (
              <button className="bd-link" onClick={() => setOpen({ p, mode: "review" })}>
                {t("ap.review")}
              </button>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
