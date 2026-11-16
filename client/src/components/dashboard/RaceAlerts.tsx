import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Flag, Settings } from "lucide-react";
import type { GoalAlert } from "@/shared/types";
import { getGoalAlerts } from "@/api/goals";
import { useLang } from "@/i18n/LanguageContext";
import GoalAlertSettingsDialog from "./GoalAlertSettingsDialog";
import "./RaceAlerts.css";

/** Target races (A) coming up: "Israel Championship in 7 days · 3 athletes without a plan". */
export default function RaceAlerts() {
  const { t, lang } = useLang();
  const navigate = useNavigate();
  const [alerts, setAlerts] = useState<GoalAlert[]>([]);
  const [settingsOpen, setSettingsOpen] = useState(false);

  const load = () =>
    getGoalAlerts()
      .then(setAlerts)
      .catch(() => setAlerts([])); // an optional card: the dashboard works without it
  useEffect(() => {
    load();
  }, []);

  return (
    <div className="ra">
      <div className="ra-head">
        <h3>
          <Flag size={16} /> {t("dash.raceAlerts")}
        </h3>
        <button className="ra-gear" onClick={() => setSettingsOpen(true)} title={t("dash.alertSettings")} aria-label={t("dash.alertSettings")}>
          <Settings size={16} />
        </button>
      </div>
      {alerts.length === 0 && <div className="ra-empty">{t("dash.noRaceAlerts")}</div>}
      {alerts.map((a) => (
        <div key={a.goal.id} className={`ra-item ${a.level}`} onClick={() => navigate(`/board?${a.goal.ownerType}=${encodeURIComponent(a.goal.ownerId)}`)}>
          <div className="ra-days">
            <b>{a.daysLeft}</b>
            <span>{t("dash.days")}</span>
          </div>
          <div className="ra-main">
            <div className="ra-title">
              {a.priority} · {a.goal.title}
            </div>
            <div className="ra-sub">
              {[a.ownerName, new Date(`${a.goal.date}T12:00:00`).toLocaleDateString(lang), a.goal.location].filter(Boolean).join(" · ")}
            </div>
            {a.participants > 0 && (
              <div className={`ra-plans${a.withoutPlan > 0 ? " missing" : ""}`}>
                {a.withoutPlan > 0
                  ? t("dash.withoutPlan").replace("{n}", String(a.withoutPlan)).replace("{total}", String(a.participants))
                  : t("dash.allPlanned")}
              </div>
            )}
          </div>
        </div>
      ))}
      {settingsOpen && (
        <GoalAlertSettingsDialog
          onClose={() => setSettingsOpen(false)}
          onSaved={() => {
            setSettingsOpen(false);
            load();
          }}
        />
      )}
    </div>
  );
}
