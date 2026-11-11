import { createPortal } from "react-dom";
import { useState } from "react";
import { X } from "lucide-react";
import { useLang } from "@/i18n/LanguageContext";
import "../athleteModals.css";

type Props = {
  goal: any;
  mode: "plan" | "review";
  onClose: () => void;
  onSave: (goalId: string, data: any) => void;
};

export default function GoalActionModal({ goal, mode, onClose, onSave }: Props) {
  const { t } = useLang();

  // start from what was already saved, so re-opening edits instead of wiping
  const [plan, setPlan] = useState({
    pacing: goal.plan?.pacing ?? "",
    nutritionPre: goal.plan?.nutritionPre ?? "",
    nutritionDuring: goal.plan?.nutritionDuring ?? "",
    hydration: goal.plan?.hydration ?? "",
    gear: goal.plan?.gear ?? "",
    schedule: goal.plan?.schedule ?? "",
    notes: goal.plan?.notes ?? "",
  });

  const [review, setReview] = useState({
    actualPacing: goal.review?.actualPacing ?? "",
    actualNutrition: goal.review?.actualNutrition ?? "",
    whatWorked: goal.review?.whatWorked ?? "",
    whatNot: goal.review?.whatNot ?? "",
    notes: goal.review?.notes ?? "",
  });

  const field = (
    obj: Record<string, string>,
    set: (v: any) => void,
    key: string,
    label: string,
    multiline = false,
  ) => (
    <div>
      <label>{label}</label>
      {multiline ? (
        <textarea rows={2} value={obj[key]} onChange={(e) => set({ ...obj, [key]: e.target.value })} />
      ) : (
        <input value={obj[key]} onChange={(e) => set({ ...obj, [key]: e.target.value })} />
      )}
    </div>
  );

  return createPortal(
    <div className="am-overlay" onClick={onClose}>
      <div className="am-dialog large" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true">
        <div className="am-head">
          <h3>
            {mode === "plan" ? t("gm.planTitle") : t("gm.reviewTitle")} — {goal.title}
          </h3>
          <button className="am-x" onClick={onClose} aria-label={t("groups.cancel")}>
            <X size={18} />
          </button>
        </div>

        {mode === "plan" && (
          <>
            {field(plan, setPlan, "pacing", t("gm.pacing"))}
            <div className="am-row2">
              {field(plan, setPlan, "nutritionPre", t("gm.nutritionPre"))}
              {field(plan, setPlan, "nutritionDuring", t("gm.nutritionDuring"))}
            </div>
            <div className="am-row2">
              {field(plan, setPlan, "hydration", t("gm.hydration"))}
              {field(plan, setPlan, "gear", t("gm.gear"))}
            </div>
            {field(plan, setPlan, "schedule", t("gm.schedule"), true)}
            {field(plan, setPlan, "notes", t("gm.notes"), true)}
          </>
        )}

        {mode === "review" && (
          <>
            <div className="am-compare">
              <b>{t("gm.planned")}:</b> {goal.plan?.pacing || "—"}
            </div>
            {field(review, setReview, "actualPacing", t("gm.actualPacing"))}

            <div className="am-compare">
              <b>{t("gm.planned")}:</b> {goal.plan?.nutritionDuring || "—"}
            </div>
            {field(review, setReview, "actualNutrition", t("gm.actualNutrition"))}

            {field(review, setReview, "whatWorked", t("gm.whatWorked"), true)}
            {field(review, setReview, "whatNot", t("gm.whatNot"), true)}
            {field(review, setReview, "notes", t("gm.notes"), true)}
          </>
        )}

        <div className="am-actions">
          <button className="am-btn" onClick={onClose}>
            {t("groups.cancel")}
          </button>
          {/* a review used to save the plan form by mistake */}
          <button className="am-btn primary" onClick={() => onSave(goal.id, mode === "plan" ? plan : review)}>
            {t("poolside.save")}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
