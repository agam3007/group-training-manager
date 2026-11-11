import { Calendar, Target, User, Users } from "lucide-react";
import type { Athlete } from "@/shared/types";
import { useLang } from "@/i18n/LanguageContext";
import "./AthleteCard.css";

interface Props {
  athlete: Athlete;
  groupNames: string[];
  onOpen: (athlete: Athlete) => void;
  onOpenCalendar: (athlete: Athlete) => void;
}

const DAY_MS = 86_400_000;

const initials = (name: string) =>
  name
    .trim()
    .split(/\s+/)
    .map((p) => p[0])
    .join("")
    .slice(0, 2);

export const isInjuredAthlete = (a: Athlete) => a.injured === true || !!a.injuries;

export default function AthleteCard({ athlete, groupNames, onOpen, onOpenCalendar }: Props) {
  const { t } = useLang();

  const injured = isInjuredAthlete(athlete);

  // nearest upcoming goal with a date
  const goal = [...(athlete.goals ?? [])]
    .filter((g: any) => g.date && new Date(g.date).getTime() >= Date.now())
    .sort((a: any, b: any) => a.date.localeCompare(b.date))[0] as any;
  const goalDays = goal ? Math.ceil((new Date(goal.date).getTime() - Date.now()) / DAY_MS) : null;

  const facts = [
    athlete.age ? t("ap.ageYears").replace("{n}", String(athlete.age)) : null,
    athlete.experience ? t("ath.experienceYears").replace("{n}", String(athlete.experience)) : null,
  ].filter(Boolean);

  return (
    <div className="ath-card" onClick={() => onOpen(athlete)}>
      <div className="ath-head">
        <div className="ath-avatar">{initials(athlete.name || "?")}</div>
        <span className="ath-name">{athlete.name || t("ap.unnamed")}</span>
      </div>

      <div className="ath-chips">
        {athlete.level && <span className="ath-chip teal">{athlete.level}</span>}
        {injured && <span className="ath-chip bad">{t("ap.activeInjury")}</span>}
      </div>

      <div className="ath-meta">
        <Users size={16} />
        {groupNames.length > 0 ? groupNames.join(" · ") : <span className="ath-faint">{t("ap.independent")}</span>}
      </div>
      <div className="ath-meta">
        <User size={16} />
        {facts.length > 0 ? facts.join(" · ") : <span className="ath-faint">—</span>}
      </div>
      <div className="ath-meta">
        <Target size={16} />
        {goal ? `${goal.title} · ${t("gd.inDays").replace("{n}", String(goalDays))}` : <span className="ath-faint">{t("gd.noGoal")}</span>}
      </div>

      <div className="ath-actions">
        <button
          className="ath-btn"
          onClick={(e) => {
            e.stopPropagation();
            onOpenCalendar(athlete);
          }}
        >
          <Calendar size={16} />
          {t("ap.calendar")}
        </button>
        <button
          className="ath-btn"
          onClick={(e) => {
            e.stopPropagation();
            onOpen(athlete);
          }}
        >
          {t("ath.profile")}
        </button>
      </div>
    </div>
  );
}
