import { laneLabel } from "@/pages/Board/splitUtils";
import { useCallback, useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { ChevronLeft, ChevronRight } from "lucide-react";
import type { AthleteWeek as Week, AthleteWeekSession } from "@/shared/types";
import { getAthleteWeek, saveFeedback } from "@/api/athletePortal";
import { useLang } from "@/i18n/LanguageContext";
import { addDays, fmtTime, sameDay, startOfWeek, toDateInput } from "../Board/boardUtils";
import "./AthleteWeek.css";

/**
 * The athlete's week (doc 18 step 6): only what the coach published, with the athlete's own adaptations, and the
 * place where the athlete reports how hard a session was (RPE 1-10 + a note). Today the coach reaches it from the
 * athlete's profile ("what the athlete sees"); with the user-invitation flow the athlete will open the same page.
 */
export default function AthleteWeek() {
  const { id = "" } = useParams();
  const { t } = useLang();
  const navigate = useNavigate();
  const [weekStart, setWeekStart] = useState(() => startOfWeek(new Date()));
  const [week, setWeek] = useState<Week | null>(null);
  const [failed, setFailed] = useState(false);

  const load = useCallback(async () => {
    setFailed(false);
    try {
      setWeek(await getAthleteWeek(id, toDateInput(weekStart)));
    } catch {
      setFailed(true);
    }
  }, [id, weekStart]);

  useEffect(() => {
    load();
  }, [load]);

  const days = Array.from({ length: 7 }, (_, i) => addDays(weekStart, i));
  const unpublished = week?.groups.filter((g) => !g.published) ?? [];

  return (
    <div className="aw">
      <div className="aw-head">
        <button className="aw-btn" onClick={() => navigate(`/athletes/${id}`)}>
          {t("aw.back")}
        </button>
        <h1>{week ? `${t("aw.title")} · ${week.athleteName}` : t("aw.title")}</h1>
        <div className="aw-nav">
          <button className="aw-btn icon" onClick={() => setWeekStart(addDays(weekStart, -7))} aria-label={t("board.prevWeek")}>
            <ChevronRight size={16} />
          </button>
          <button className="aw-btn" onClick={() => setWeekStart(startOfWeek(new Date()))}>
            {t("board.thisWeek")}
          </button>
          <button className="aw-btn icon" onClick={() => setWeekStart(addDays(weekStart, 7))} aria-label={t("board.nextWeek")}>
            <ChevronLeft size={16} />
          </button>
        </div>
      </div>
      <p className="aw-sub">{t("aw.preview")}</p>

      {failed && <div className="aw-banner bad">{t("aw.failed")}</div>}
      {unpublished.map((g) => (
        <div key={g.groupId} className="aw-banner">
          {t("aw.unpublished").replace("{g}", g.groupName)}
        </div>
      ))}

      {week &&
        days.map((d) => {
          const list = week.sessions.filter((s) => sameDay(new Date(s.startTime), d));
          if (list.length === 0) return null;
          return (
            <section key={d.toISOString()} className="aw-day">
              <h2>
                {t(`day.full.${d.getDay()}`)}{" "}
                <bdi dir="ltr">
                  {d.getDate()}.{d.getMonth() + 1}
                </bdi>
              </h2>
              {list.map((s) => (
                <SessionCard key={s.id} s={s} athleteId={id} onSaved={load} />
              ))}
            </section>
          );
        })}

      {week && week.sessions.length === 0 && unpublished.length === 0 && !failed && <div className="aw-banner">{t("aw.empty")}</div>}
    </div>
  );
}

function SessionCard({ s, athleteId, onSaved }: { s: AthleteWeekSession; athleteId: string; onSaved: () => void }) {
  const { t } = useLang();
  const [rpe, setRpe] = useState(s.feedback?.rpe ?? 0);
  const [note, setNote] = useState(s.feedback?.note ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const started = new Date(s.startTime).getTime() <= Date.now();
  const tr = s.training;

  const save = async () => {
    if (!rpe) return;
    setBusy(true);
    setError(false);
    try {
      await saveFeedback(athleteId, s.id, rpe, note);
      onSaved();
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <article className={`aw-card ${s.cancelled ? "cancelled" : ""}`} style={{ ["--aw-c" as string]: s.groupColor || "var(--accent)" }}>
      <div className="aw-time">
        <bdi dir="ltr">
          {fmtTime(s.startTime)}–{fmtTime(s.endTime)}
        </bdi>
        {s.groupName && <span>{s.groupName}</span>}
        {s.personal && <span className="aw-tag">{t("board.personalSession")}</span>}
        {s.cancelled && <span className="aw-tag bad">{t("board.cancelled")}</span>}
        {s.adaptation?.mode === "adapted" && <span className="aw-tag">{`${t("board.adapted")} ${s.adaptation.scale ?? 100}%`}</span>}
        {s.adaptation?.mode === "replaced" && <span className="aw-tag">{t("board.ownWorkout")}</span>}
        {s.level && <span className="aw-tag">{`${s.level.name}${s.level.lanes.length ? ` · ${t("dv.lanes")} ${laneLabel(s.level.lanes)}` : ""}`}</span>}
      </div>
      <h3>{s.title || t("aw.noWorkout")}</h3>
      {tr?.duration ? (
        <p className="aw-meta">
          {tr.duration} {t("plan.min")}
        </p>
      ) : null}
      {tr?.description && <p className="aw-text">{tr.description}</p>}
      {/* the session notes and a level's note are for the staff for now (the coach's choice); a personal adaptation's note is for the athlete */}
      {s.adaptation?.note && <p className="aw-text aw-notes">{s.adaptation.note}</p>}

      {started && !s.cancelled && (
        <div className="aw-fb">
          <span>{t("aw.rpeQuestion")}</span>
          <div className="aw-rpe" role="group" aria-label="RPE">
            {Array.from({ length: 10 }, (_, i) => i + 1).map((n) => (
              <button key={n} className={rpe === n ? "on" : ""} onClick={() => setRpe(n)}>
                {n}
              </button>
            ))}
          </div>
          <input type="text" value={note} placeholder={t("aw.note")} onChange={(e) => setNote(e.target.value)} />
          <button className="aw-btn primary" disabled={busy || !rpe} onClick={save}>
            {s.feedback ? t("aw.update") : t("aw.send")}
          </button>
          {s.feedback && <small>{t("aw.sent")}</small>}
          {error && <small className="bad">{t("aw.failed")}</small>}
        </div>
      )}
    </article>
  );
}
