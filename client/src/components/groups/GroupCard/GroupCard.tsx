import { Calendar, Pencil, User, Users } from "lucide-react";
import type { Group } from "@/shared/types";
import { useLang } from "@/i18n/LanguageContext";
import { groupLabel } from "../labels";
import "./GroupCard.css";

interface Props {
  group: Group;
  athleteCount: number;
  onOpen: (group: Group) => void;
  onOpenCalendar: (group: Group) => void;
}

const DEFAULT_COLOR = "#2563EB";

const pad = (n: number) => n.toString().padStart(2, "0");

export default function GroupCard({ group, athleteCount, onOpen, onOpenCalendar }: Props) {
  const { t } = useLang();

  // distinct training days, Sunday first; keep the time range as a tooltip
  const days = [...group.schedule]
    .sort((a, b) => a.day - b.day)
    .map((s) => ({
      day: s.day,
      title: `${pad(s.start.hour)}:${pad(s.start.min)}${s.end ? `–${pad(s.end.hour)}:${pad(s.end.min)}` : ""}`,
    }));

  return (
    <div className="grp-card" onClick={() => onOpen(group)}>
      <div className="grp-head">
        <span className="grp-dot" style={{ background: group.color || DEFAULT_COLOR }} />
        <span className="grp-name">{group.name || t("groups.unnamed")}</span>
      </div>

      <div className="grp-chips">
        {group.level && <span className="grp-chip teal">{groupLabel(t, "group.level", group.level)}</span>}
        {group.sport && <span className="grp-chip dim">{groupLabel(t, "group.sport", group.sport)}</span>}
      </div>

      <div className="grp-meta">
        <User size={16} />
        {group.coach || t("groups.noCoach")}
      </div>
      <div className="grp-meta">
        <Users size={16} />
        {group.maxAthletes ? `${athleteCount}/${group.maxAthletes}` : athleteCount} {t("groups.athletes")}
      </div>

      <div className="grp-days">
        {days.map((d, i) => (
          <span className="grp-day" key={i} title={d.title}>
            {t(`day.short.${d.day}`)}
          </span>
        ))}
      </div>

      <div className="grp-actions">
        <button
          className="grp-btn"
          onClick={(e) => {
            e.stopPropagation();
            onOpenCalendar(group);
          }}
        >
          <Calendar size={16} />
          {t("groups.calendar")}
        </button>
        <button
          className="grp-btn"
          onClick={(e) => {
            e.stopPropagation();
            onOpen(group);
          }}
          title={t("groups.edit")}
          aria-label={t("groups.edit")}
        >
          <Pencil size={16} />
        </button>
      </div>
    </div>
  );
}
