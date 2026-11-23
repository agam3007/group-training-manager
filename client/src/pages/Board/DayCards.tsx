import { useState } from "react";
import { CalendarPlus, Plus } from "lucide-react";
import type { BoardEvent, GoalEvent, SessionOccurrence } from "@/shared/types";
import { useLang } from "@/i18n/LanguageContext";
import { DEFAULT_GROUP_COLOR, fmtTime, sameDay, toDateInput } from "./boardUtils";
import type { SkeletonSlot } from "./ProgramBar";

/**
 * The week as day cards (wireframe weekly-plan): one column per day listing that day's sessions as cards, with the
 * plan's empty slots, events and goals in the same column. The other view is the time grid; the board switches between them.
 */
export default function DayCards({
  days,
  sessions,
  skeleton,
  events,
  goals,
  showGroup,
  athleteView,
  onOpen,
  onAddSession,
  onAddEvent,
  onOpenEvent,
  onOpenGoal,
  onOpenPlan,
  drag,
}: {
  days: Date[];
  sessions: SessionOccurrence[];
  skeleton: SkeletonSlot[];
  events: BoardEvent[];
  goals: GoalEvent[];
  /** no group filter: each card says which group it is */
  showGroup: boolean;
  athleteView: boolean;
  onOpen: (occ: SessionOccurrence) => void;
  onAddSession: (day: Date) => void;
  onAddEvent: (day: Date) => void;
  onOpenEvent: (ev: BoardEvent, day: Date) => void;
  onOpenGoal: (g: GoalEvent) => void;
  onOpenPlan: () => void;
  /** drag and drop, owned by the board (it knows how to move a session and write a workout) */
  drag: {
    start: (occ: SessionOccurrence) => void;
    end: () => void;
    accepts: (e: React.DragEvent) => boolean;
    dropOnDay: (e: React.DragEvent, day: Date) => void;
    dropOnSession: (e: React.DragEvent, occ: SessionOccurrence) => boolean;
  };
}) {
  const { t } = useLang();
  const today = new Date();
  const [overDay, setOverDay] = useState<string | null>(null);
  const [overCard, setOverCard] = useState<string | null>(null);

  return (
    <div className="bd-cards">
      {days.map((d) => {
        const key = toDateInput(d);
        const list = sessions.filter((s) => sameDay(new Date(s.startTime), d)).sort((a, b) => a.startTime.localeCompare(b.startTime));
        const dayEvents = events.filter((e) => toDateInput(new Date(e.startTime)) === key);
        const dayGoals = goals.filter((g) => g.date <= key && (g.endDate ?? g.date) >= key);
        const slots = skeleton.filter((k) => k.date === key);
        const empty = !list.length && !dayEvents.length && !dayGoals.length && !slots.length;
        return (
          <section
            key={key}
            className={`bd-card-day ${sameDay(d, today) ? "today" : ""} ${overDay === key ? "drop" : ""}`}
            onDragOver={(e) => {
              if (!drag.accepts(e)) return;
              e.preventDefault();
              setOverDay(key);
            }}
            onDragLeave={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget as Node)) setOverDay((o) => (o === key ? null : o));
            }}
            onDrop={(e) => {
              setOverDay(null);
              setOverCard(null);
              drag.dropOnDay(e, d);
            }}
          >
            <header>
              <small>
                <bdi dir="ltr">
                  {d.getDate()}.{d.getMonth() + 1}
                </bdi>
                {sameDay(d, today) ? ` · ${t("board.today")}` : ""}
              </small>
              <b>{t(`day.full.${d.getDay()}`)}</b>
            </header>

            {dayGoals.map((g) => (
              <button key={g.id} className={`bd-goal bd-goal-${g.kind === "race" ? g.priority ?? "B" : g.kind}`} onClick={() => onOpenGoal(g)} title={g.title}>
                <b>{g.kind === "race" ? g.priority ?? "B" : t(`goal.kind.${g.kind}`).slice(0, 1)}</b>
                <span>{g.title}</span>
              </button>
            ))}

            {list.map((s) => {
              const training = s.myPlan?.mode === "replaced" ? s.myPlan.training : s.plannedTraining;
              const minutes = training?.duration;
              const names = (s.staff ?? []).map((x) => x.name).join(", ");
              return (
                <button
                  key={s.id}
                  draggable={s.status !== "cancelled" && !s.source}
                  onDragStart={(e) => {
                    drag.start(s);
                    e.dataTransfer.effectAllowed = "move";
                    e.dataTransfer.setData("text/plain", s.id);
                  }}
                  onDragEnd={() => {
                    drag.end();
                    setOverDay(null);
                    setOverCard(null);
                  }}
                  onDragOver={(e) => {
                    // a library workout over a card = "put this workout in this session"
                    if (s.status === "cancelled" || s.source || !e.dataTransfer.types.includes("trainingid")) return;
                    e.preventDefault();
                    e.stopPropagation();
                    setOverCard(s.id);
                  }}
                  onDragLeave={() => setOverCard((o) => (o === s.id ? null : o))}
                  onDrop={(e) => {
                    setOverCard(null);
                    if (drag.dropOnSession(e, s)) {
                      e.stopPropagation();
                      setOverDay(null);
                    }
                  }}
                  className={`bd-dcard bd-ev-${s.status} ${s.personal ? "bd-ev-personal" : ""} ${overCard === s.id ? "lib-over" : ""}`}
                  style={{ ["--bd-c" as string]: s.groupColor || DEFAULT_GROUP_COLOR }}
                  onClick={() => onOpen(s)}
                >
                  <span className="bd-dcard-time">
                    <i className="bd-dot" />
                    <bdi dir="ltr">
                      {fmtTime(s.startTime)}–{fmtTime(s.endTime)}
                    </bdi>
                  </span>
                  {(showGroup || s.personal) && <span className="bd-dcard-group">{s.groupName}</span>}
                  {s.status !== "cancelled" &&
                    (training ? (
                      <b className="bd-dcard-title">{training.title || t("board.untitled")}</b>
                    ) : (
                      <b className="bd-dcard-title bd-ev-empty">{t("board.noPlan")}</b>
                    ))}
                  {names && <span className="bd-dcard-meta">{names}</span>}
                  {minutes ? (
                    <span className="bd-dcard-meta">
                      {minutes} {t("plan.min")}
                    </span>
                  ) : null}
                  <span className="bd-dcard-tags">
                    {s.status === "moved" && <span className="bd-tag">{t("board.moved")}</span>}
                    {s.status === "cancelled" && <span className="bd-tag">{t("board.cancelled")}</span>}
                    {s.status === "extra" && !s.personal && <span className="bd-tag">{t("board.extra")}</span>}
                    {s.personal && <span className="bd-tag">{t("board.personalSession")}</span>}
                    {s.myPlan?.mode === "adapted" && <span className="bd-tag bd-tag-accent">{`${t("board.adapted")} ${s.myPlan.scale ?? 100}%`}</span>}
                    {s.myPlan?.mode === "replaced" && <span className="bd-tag bd-tag-accent">{t("board.ownWorkout")}</span>}
                    {!athleteView && !!s.adaptations?.length && <span className="bd-tag bd-tag-accent">{`${s.adaptations.length} ${t("board.adaptationsShort")}`}</span>}
                    {s.report && <span className="bd-tag bd-tag-accent">{t(`board.exec.${s.report.status}`)}</span>}
                    {!!s.athleteFeedback?.length && (
                      <span className="bd-tag bd-tag-accent">{`RPE ${(s.athleteFeedback.reduce((n, f) => n + f.rpe, 0) / s.athleteFeedback.length).toFixed(1)}`}</span>
                    )}
                  </span>
                </button>
              );
            })}

            {slots.map((k) => (
              <button key={k.id} className="bd-skel" onClick={onOpenPlan} title={t("plan.skeletonHint")}>
                <b>{[k.sport ? t(`lib.sport.${k.sport}`) : null, k.plannedMinutes ? `${k.plannedMinutes} ${t("plan.min")}` : null].filter(Boolean).join(" · ") || t("plan.skeleton")}</b>
                <span>{k.focus || t("plan.skeleton")}</span>
              </button>
            ))}

            {dayEvents.map((e) => (
              <button key={e.id} className="bd-evchip" onClick={() => onOpenEvent(e, d)} title={[e.title, e.note].filter(Boolean).join(" · ")}>
                <bdi dir="ltr">{fmtTime(e.startTime)}</bdi>
                <span>{e.title}</span>
              </button>
            ))}

            <div className={`bd-card-add ${empty ? "empty" : ""}`}>
              <button onClick={() => onAddSession(d)}>
                <Plus size={14} /> {t("view.addWorkout")}
              </button>
              <button onClick={() => onAddEvent(d)}>
                <CalendarPlus size={14} /> {t("ev.new")}
              </button>
            </div>
          </section>
        );
      })}
    </div>
  );
}
