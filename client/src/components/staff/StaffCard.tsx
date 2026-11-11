import { Clock, Layers, Users } from "lucide-react";
import type { Group, StaffListItem } from "@/shared/types";
import { useLang } from "@/i18n/LanguageContext";
import { activeAssignments, areaLabel, docAlerts, formatHours } from "./staffUtils";
import "../athletes/athleteCard/AthleteCard.css";

interface Props {
  staff: StaffListItem;
  groups: Group[];
  onOpen: () => void;
  onOpenHours: () => void;
}

const initials = (name: string) =>
  name
    .trim()
    .split(/\s+/)
    .map((p) => p[0])
    .join("")
    .slice(0, 2);

// same card language as groups / athletes (ath- classes), fixed height
export default function StaffCard({ staff, groups, onOpen, onOpenHours }: Props) {
  const { t } = useLang();

  const groupNames = [...new Set(activeAssignments(staff).map((a) => groups.find((g) => g.id === a.groupId)?.name).filter(Boolean))] as string[];
  const alerts = docAlerts(staff);

  return (
    <div className={`ath-card${staff.active ? "" : " inactive"}`} onClick={onOpen}>
      <div className="ath-head">
        <div className="ath-avatar">{initials(staff.name || "?")}</div>
        <span className="ath-name">{staff.name}</span>
      </div>

      <div className="ath-chips">
        <span className="ath-chip teal">{t(`st.role.${staff.role}`)}</span>
        {!staff.active && <span className="ath-chip dim">{t("st.inactive")}</span>}
        {alerts.missingContract && <span className="ath-chip warn">{t("st.alertNoContract")}</span>}
        {alerts.expired > 0 && <span className="ath-chip bad">{t("st.alertExpired")}</span>}
        {alerts.expired === 0 && alerts.soon > 0 && <span className="ath-chip warn">{t("st.alertSoon")}</span>}
      </div>

      <div className="ath-meta">
        <Users size={16} />
        {groupNames.length > 0 ? groupNames.join(" · ") : <span className="ath-faint">{t("st.noGroups")}</span>}
      </div>
      <div className="ath-meta">
        <Layers size={16} />
        {staff.responsibilities.length > 0 ? staff.responsibilities.map((r) => areaLabel(t, r)).join(" · ") : <span className="ath-faint">{t("st.noResponsibilities")}</span>}
      </div>
      <div className="ath-meta">
        <Clock size={16} />
        {t("st.hoursThisMonth").replace("{h}", formatHours(staff.monthHours))}
      </div>

      <div className="ath-actions">
        <button
          className="ath-btn"
          onClick={(e) => {
            e.stopPropagation();
            onOpenHours();
          }}
        >
          <Clock size={16} />
          {t("st.hours")}
        </button>
        <button
          className="ath-btn"
          onClick={(e) => {
            e.stopPropagation();
            onOpen();
          }}
        >
          {t("ath.profile")}
        </button>
      </div>
    </div>
  );
}
