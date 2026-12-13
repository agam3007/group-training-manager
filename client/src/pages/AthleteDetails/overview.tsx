import { Spinner } from "@/components/shared/Spinner";
import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { AlertTriangle, Calendar, Repeat, Target, TrendingUp, Trophy } from "lucide-react";
import type { Athlete, AthleteAnalytics, SessionOccurrence } from "@/shared/types";
import { getSessionsRange } from "@/api/sessions";
import { AthleteAttendancePanel, LoadPanel, ProgressPanel, rateTone } from "@/components/analytics/panels";
import { ZonesTable } from "@/components/athletes";
import { useLang } from "@/i18n/LanguageContext";
import { isInjured } from "./tabs";

const DAY_MS = 86_400_000;

type Sport = "swim" | "run" | "bike";
const SPORTS: Sport[] = ["swim", "run", "bike"];

const secondsToTime = (sec: number) => {
  const m = Math.floor(sec / 60);
  const s = Math.round(sec % 60);
  return `${m}:${s.toString().padStart(2, "0")}`;
};

const UPCOMING_DAYS = 14;

/** The athlete's next sessions (their groups + personal), with their personal adaptations marked. */
function UpcomingSessions({ athleteId }: { athleteId: string }) {
  const { t, lang } = useLang();
  const navigate = useNavigate();
  const [sessions, setSessions] = useState<SessionOccurrence[] | null>(null);

  useEffect(() => {
    const from = new Date();
    const to = new Date(from.getTime() + UPCOMING_DAYS * DAY_MS);
    getSessionsRange(from, to, { athleteId })
      .then((list) => setSessions(list.filter((s) => s.status !== "cancelled")))
      .catch(() => setSessions([]));
  }, [athleteId]);

  const tag = (s: SessionOccurrence) => {
    if (s.myPlan?.mode === "adapted") return `${t("board.adapted")} ${s.myPlan.scale ?? 100}%`;
    if (s.myPlan?.mode === "replaced") return t("board.ownWorkout");
    if (s.personal) return t("board.personalSession");
    if (s.status === "moved") return t("board.moved");
    return "";
  };

  return (
    <section className="gd-card">
      <div className="gd-card-head">
        <h3>{t("ap.upcoming")}</h3>
        <button className="ap-sport-tag" onClick={() => navigate(`/board?athlete=${encodeURIComponent(athleteId)}`)}>
          {t("ap.openBoard")}
        </button>
      </div>
      {sessions === null ? (
        <div className="gd-empty"><Spinner label={t("common.loading")} /></div>
      ) : sessions.length === 0 ? (
        <div className="gd-empty">{t("ap.noUpcoming")}</div>
      ) : (
        <div className="ap-upcoming">
          {sessions.slice(0, 6).map((s) => {
            const start = new Date(s.startTime);
            const title = s.myPlan?.mode === "replaced" ? s.myPlan.training?.title : s.plannedTraining?.title;
            const label = tag(s);
            return (
              <div key={s.id} className="ap-upcoming-row">
                <div className="ap-upcoming-when">
                  <b>{start.toLocaleDateString(lang, { weekday: "short", day: "numeric", month: "numeric" })}</b>
                  <bdi dir="ltr">{start.toLocaleTimeString(lang, { hour: "2-digit", minute: "2-digit", hour12: false })}</bdi>
                </div>
                <div className="ap-upcoming-what">
                  <span>{s.personal ? s.title || s.groupName : s.groupName}</span>
                  <span className="ap-upcoming-plan">{title || t("board.noPlan")}</span>
                </div>
                {label && <span className={`ap-upcoming-tag${s.myPlan ? " accent" : ""}`}>{label}</span>}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}

/**
 * Professional overview of one athlete, in the same language as the group dashboard:
 * key numbers, attendance, planned load, personal progress and the working zones.
 */
export function OverviewTab({
  athlete,
  analytics,
  onOpenZones,
  onOpenCalculator,
}: {
  athlete: Athlete;
  analytics: AthleteAnalytics | null;
  onOpenZones: () => void;
  onOpenCalculator: () => void;
}) {
  const { t, lang } = useLang();

  const rate = analytics?.attendance.rate ?? null;
  const thisWeek = analytics?.volume[analytics.volume.length - 1];

  const nextGoal = useMemo(
    () =>
      [...(athlete.goals ?? [])]
        .filter((g: any) => g.date && new Date(g.date).getTime() >= Date.now())
        .sort((a: any, b: any) => a.date.localeCompare(b.date))[0] as any,
    [athlete.goals],
  );
  const goalDays = nextGoal ? Math.ceil((new Date(nextGoal.date).getTime() - Date.now()) / DAY_MS) : null;

  // the sport of the most recent test decides which zones to show here
  const latestTest = useMemo(
    () => [...(athlete.tests ?? [])].sort((a, b) => (b.date ?? "").localeCompare(a.date ?? ""))[0],
    [athlete.tests],
  );
  const testSport = (latestTest?.sport ?? "swim") as Sport;
  // the sport tag on the zones card cycles through the sports on click
  const [picked, setPicked] = useState<Sport | null>(null);
  const zoneSport = picked ?? testSport;
  const nextSport = SPORTS[(SPORTS.indexOf(zoneSport) + 1) % SPORTS.length];
  const zoneTest = useMemo(
    () => [...(athlete.tests ?? [])].filter((x) => x.sport === zoneSport).sort((a, b) => (b.date ?? "").localeCompare(a.date ?? ""))[0],
    [athlete.tests, zoneSport],
  );
  const hasZones = !!(athlete.zones as Record<string, unknown> | undefined)?.[zoneSport];

  return (
    <>
      {isInjured(athlete) && (
        <div className="ap-banner wide">
          <AlertTriangle size={16} />
          {t("ap.activeInjury")}: {(athlete as any).injuryType || athlete.injuries || "—"}
          {athlete.limitations ? ` · ${athlete.limitations}` : ""}
          {athlete.injuryReturnDate ? ` · ${t("ap.injuryReturn")}: ${new Date(athlete.injuryReturnDate).toLocaleDateString()}` : ""}
        </div>
      )}

      <div className="gd-kpis">
        <div className="gd-kpi">
          <div className="gd-kpi-icon">
            <TrendingUp size={20} />
          </div>
          <div>
            <div className={`gd-kpi-value ${rateTone(rate)}`}>{rate === null ? "—" : `${Math.round(rate * 100)}%`}</div>
            <div className="gd-kpi-label">{t("gd.kpiAttendance").replace("{n}", String(analytics?.windowDays ?? 60))}</div>
          </div>
        </div>

        <div className="gd-kpi">
          <div className="gd-kpi-icon">
            <Calendar size={20} />
          </div>
          <div>
            <div className="gd-kpi-value">{thisWeek ? thisWeek.sessions : "—"}</div>
            <div className="gd-kpi-label">{t("gd.kpiWeek")}</div>
          </div>
        </div>

        <div className="gd-kpi">
          <div className="gd-kpi-icon">
            <Trophy size={20} />
          </div>
          <div>
            <div className="gd-kpi-value">{latestTest ? (testSport === "bike" ? `${latestTest.value}w` : secondsToTime(latestTest.value)) : "—"}</div>
            <div className="gd-kpi-label">{latestTest ? `${t("ap.lastTest")} · ${latestTest.type}` : t("ap.testsEmpty")}</div>
          </div>
        </div>

        <div className="gd-kpi">
          <div className="gd-kpi-icon">
            <Target size={20} />
          </div>
          <div>
            <div className="gd-kpi-value">{goalDays !== null ? t("gd.inDays").replace("{n}", String(goalDays)) : "—"}</div>
            <div className="gd-kpi-label">{nextGoal ? nextGoal.title : t("gd.noGoal")}</div>
          </div>
        </div>
      </div>

      <div className="gd-grid">
        <div className="gd-col">
          <AthleteAttendancePanel analytics={analytics} />
          <LoadPanel volume={analytics?.volume} scope="athlete" />
          <ProgressPanel athletes={[athlete]} scope="athlete" />
        </div>

        <div className="gd-col">
          <UpcomingSessions athleteId={athlete.id} />
          <section className="gd-card">
            <div className="gd-card-head">
              <h3>{t("ap.workZones")}</h3>
              <button
                className="ap-sport-tag"
                onClick={() => setPicked(nextSport)}
                title={t("ap.switchSport").replace("{sport}", t(`group.sport.${nextSport}`))}
              >
                {t(`group.sport.${zoneSport}`)}
                <Repeat size={12} />
              </button>
            </div>

            {hasZones ? (
              <ZonesTable zones={athlete.zones} sport={zoneSport} />
            ) : (
              <div className="gd-empty">{t("ap.zonesEmpty")}</div>
            )}

            <div className="ap-card-actions">
              <button className="ap-btn" onClick={onOpenZones}>
                {t("ap.allZones")}
              </button>
              <button className="ap-btn primary" onClick={onOpenCalculator}>
                {t("ap.calculator")}
              </button>
            </div>
            {zoneTest?.date && (
              <div className="gd-caption">
                {t("ap.zonesSource")}: {zoneTest.type} · {new Date(zoneTest.date).toLocaleDateString(lang)}
              </div>
            )}
          </section>
        </div>
      </div>
    </>
  );
}
