import { Activity, Users, BarChart3, AlertTriangle } from "lucide-react";
import "./Stats.css";
import { useLang } from "@/i18n/LanguageContext";

interface Props {
  athletes: number;
  groups: number;
  trainingsToday: number;
  callsPending: number;
}

export default function Stats({
  athletes,
  groups,
  trainingsToday,
  callsPending,
}: Props) {
  const { t } = useLang();

  const items = [
    { icon: Activity, value: athletes, label: t("dash.stats.athletes") },
    { icon: Users, value: groups, label: t("dash.stats.groups") },
    { icon: BarChart3, value: trainingsToday, label: t("dash.stats.trainingsToday") },
    { icon: AlertTriangle, value: callsPending, label: t("dash.stats.atRisk") },
  ];

  return (
    <div className="dash-stats-container">
      {items.map(({ icon: Icon, value, label }) => (
        <div className="dash-stat-item" key={label}>
          <div className="dash-stat-icon">
            <Icon size={20} />
          </div>
          <div>
            <div className="dash-stat-value">{value}</div>
            <div className="dash-stat-label">{label}</div>
          </div>
        </div>
      ))}
    </div>
  );
}
