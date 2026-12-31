import { useEffect, useState } from "react";
import { CalendarPlus, Plus } from "lucide-react";
import type { BoardEvent, DeviceActivity, GoalEvent, Group, SessionOccurrence } from "@/shared/types";
import { useLang } from "@/i18n/LanguageContext";
import { DEFAULT_GROUP_COLOR, athletesRpe, canFeedback, emptyText, fmtTime, sameDay, toDateInput, whenText } from "./boardUtils";
import type { SkeletonSlot } from "./ProgramBar";
import BlockActions, { type BlockChange } from "./BlockActions";
import { FeedbackChip, feedbackTone, type FeedbackAthlete } from "./SessionFeedback";
import SportMark from "./SportMark";
import { DeviceLine, UnplannedItem, WatchMark } from "./Watch";
import { TestChip } from "./TestResult";
import { GhostItem, PostponedTag, type Ghost } from "./Postponed";
import { autoTitle, toParts, workoutLabel, workoutStats, type WorkoutPart } from "./workoutParts";
import { divisionsFor, SUBGROUP_COLORS } from "./splitUtils";

/**
 * The week as day cards (wireframe weekly-plan): one column per day listing that day's sessions as cards, with the
 * plan's empty slots, events and goals in the same column. The other view is the time grid; the board switches between them.
 */
export default function DayCards({
  days,
  sessions,
  ghosts,
  skeleton,
  events,
  goals,
  showGroup,
  athleteView,
  onOpen,
  onDuplicated,
  onBlockChange,
  onAddSession,
  onAddEvent,
  onOpenEvent,
  onOpenGoal,
  onOpenPlan,
  drag,
  groups,
  feedbackAthlete,
  onFeedback,
  onTest,
  unplanned = [],
  onAdoptActivity,
  onIgnoreActivity,
}: {
  days: Date[];
  sessions: SessionOccurrence[];
  /** where sessions were missed and then postponed (see Postponed.tsx) */
  ghosts: Ghost[];
  skeleton: SkeletonSlot[];
  events: BoardEvent[];
  goals: GoalEvent[];
  /** no group filter: each card says which group it is */
  showGroup: boolean;
  athleteView: boolean;
  onOpen: (occ: SessionOccurrence) => void;
  /** copies were made with a card's ⧉ */
  onDuplicated: (count: number) => void;
  /** a card's delete / cancel / restore */
  onBlockChange: BlockChange;
  onAddSession: (day: Date) => void;
  onAddEvent: (day: Date) => void;
  onOpenEvent: (ev: BoardEvent, day: Date) => void;
  onOpenGoal: (g: GoalEvent) => void;
  onOpenPlan: () => void;
  /** the athlete's watch: activities done but not planned (grey cards), see Watch.tsx */
  unplanned?: DeviceActivity[];
  onAdoptActivity?: (a: DeviceActivity) => void;
  onIgnoreActivity?: (a: DeviceActivity) => void;
  /** drag and drop, owned by the board (it knows how to move a session and write a workout) */
  drag: {
    start: (occ: SessionOccurrence) => void;
    end: () => void;
    accepts: (e: React.DragEvent) => boolean;
    dropOnDay: (e: React.DragEvent, day: Date) => void;
  };
  /** to show what each level does when a session's levels do different things */
  groups: Group[];
  /** the filtered athlete: feedback on a group session is about them */
  feedbackAthlete?: FeedbackAthlete;
  onFeedback: (occ: SessionOccurrence) => void;
  /** a test session's result window */
  onTest?: (occ: SessionOccurrence) => void;
}) {
  const { t } = useLang();
  const today = new Date();
  const [overDay, setOverDay] = useState<string | null>(null);
  // a click on a day's empty space: what to add there (a session or an event), at the click
  const [addAt, setAddAt] = useState<{ day: Date; x: number; y: number } | null>(null);
  useEffect(() => {
    if (!addAt) return;
    const close = (e: Event) => {
      if (e instanceof KeyboardEvent && e.key !== "Escape") return;
      if (e instanceof MouseEvent && (e.target as HTMLElement).closest(".bd-addmenu")) return;
      setAddAt(null);
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", close);
    window.addEventListener("scroll", close, true);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", close);
      window.removeEventListener("scroll", close, true);
    };
  }, [addAt]);
  const openAdd = (e: React.MouseEvent, day: Date) => {
    // only the day's own space: a session, an event or a goal opens itself
    if ((e.target as HTMLElement).closest("button, a, input, select")) return;
    setAddAt({ day, x: Math.min(e.clientX, window.innerWidth - 190), y: Math.min(e.clientY, window.innerHeight - 110) });
  };
  const label = (p: WorkoutPart) => p.name || t(`blk.kind.${p.kind}`);

  /** one line per level, only when the levels of a session do not all do the base workout */
  const levelLines = (s: SessionOccurrence) => {
    const group = groups.find((g) => g.id === s.groupId);
    const division = divisionsFor(group?.divisions, s.plannedTraining, s.sports)[0];
    const variants = (s.split?.variants ?? []).filter((v) => division && v.divisionId === division.id);
    if (!division || !variants.some((v) => v.mode !== "inherit")) return [];
    return division.subgroups.map((sub, i) => {
      const v = variants.find((x) => x.subgroupId === sub.id && !x.lane);
      const w = v?.mode === "replaced" ? v.training : s.plannedTraining;
      const empty = !w?.steps?.length;
      const text = empty
        ? t("sb.noWorkout")
        : [workoutStats(w.steps, t("tp.km"), t("plan.min")) || workoutLabel(w, label), v?.mode === "scaled" ? `${v.scale ?? 100}%` : ""].filter(Boolean).join(" · ");
      return { id: sub.id, name: sub.name, color: sub.color ?? SUBGROUP_COLORS[i % SUBGROUP_COLORS.length], text, empty };
    });
  };

  return (
    <div className="bd-cards">
      {days.map((d) => {
        const key = toDateInput(d);
        const list = sessions.filter((s) => sameDay(new Date(s.startTime), d)).sort((a, b) => a.startTime.localeCompare(b.startTime));
        const dayGhosts = ghosts.filter((g) => sameDay(new Date(g.startTime), d));
        const dayActs = unplanned.filter((a) => a.startLocal.slice(0, 10) === key);
        const dayEvents = events.filter((e) => toDateInput(new Date(e.startTime)) === key);
        const dayGoals = goals.filter((g) => g.date <= key && (g.endDate ?? g.date) >= key);
        const slots = skeleton.filter((k) => k.date === key);
        const empty = !list.length && !dayGhosts.length && !dayActs.length && !dayEvents.length && !dayGoals.length && !slots.length;
        return (
          <section
            key={key}
            className={`bd-card-day ${sameDay(d, today) ? "today" : ""} ${overDay === key ? "drop" : ""} ${addAt && sameDay(addAt.day, d) ? "adding" : ""}`}
            onClick={(e) => openAdd(e, d)}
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
              <Plus size={14} className="bd-card-plus" aria-hidden />
            </header>

            <div className="bd-card-list">

            {dayGoals.map((g) => (
              <button key={g.id} className={`bd-goal bd-goal-${g.kind === "race" ? g.priority ?? "B" : g.kind}`} onClick={() => onOpenGoal(g)} title={g.title}>
                <b>{g.kind === "race" ? g.priority ?? "B" : t(`goal.kind.${g.kind}`).slice(0, 1)}</b>
                <span>{g.title}</span>
              </button>
            ))}

            {list.map((s) => {
              const training = s.myPlan?.mode === "replaced" ? s.myPlan.training : s.plannedTraining;
              // a workout built from parts shows them as chips; a title the coach typed still shows above them
              const parts = toParts(training?.steps);
              const named = parts.some((p) => p.source) ? parts : [];
              const ownTitle = training?.title && training.title !== autoTitle(parts, label) ? training.title : "";
              const minutes = training?.duration;
              const stats = !minutes && named.length ? workoutStats(training?.steps, t("tp.km"), t("plan.min")) : "";
              const names = (s.staff ?? []).map((x) => x.name).join(", ");
              const levels = athleteView ? [] : levelLines(s);
              return (
                <button
                  key={s.id}
                  draggable={s.status !== "cancelled" && !s.source}
                  onDragStart={(e) => {
                    drag.start(s);
                    e.dataTransfer.effectAllowed = "copyMove";
                    e.dataTransfer.setData("text/plain", s.id);
                  }}
                  onDragEnd={() => {
                    drag.end();
                    setOverDay(null);
                  }}
                  className={`bd-dcard bd-ev-${s.status} ${s.personal ? "bd-ev-personal" : ""} ${feedbackTone(s, feedbackAthlete)}`}
                  style={{ ["--bd-c" as string]: s.groupColor || DEFAULT_GROUP_COLOR }}
                  onClick={() => onOpen(s)}
                >
                  <BlockActions occ={s} onDuplicated={onDuplicated} onChange={onBlockChange} />
                  <span className="bd-dcard-time">
                    <i className="bd-dot" />
                    <bdi dir={s.timeOfDay ? undefined : "ltr"}>{whenText(s, t)}</bdi>
                    <SportMark occ={s} athleteView={athleteView} />
                    <WatchMark occ={s} />
                  </span>
                  {(showGroup || s.personal) && <span className="bd-dcard-group">{s.groupName}</span>}
                  {s.status !== "cancelled" && levels.length > 0 ? (
                    <span className="bd-dcard-levels">
                      {levels.map((l) => (
                        <span key={l.id} className={`bd-dcard-level${l.empty ? " none" : ""}`} style={{ ["--c" as string]: l.color }}>
                          <i />
                          <b>{l.name}</b>
                          <span>{l.text}</span>
                        </span>
                      ))}
                    </span>
                  ) : s.status !== "cancelled" &&
                    (training && named.length ? (
                      <>
                        {ownTitle && <b className="bd-dcard-title">{ownTitle}</b>}
                        <span className="bd-dcard-parts">
                          {named.map((p) => (
                            <span key={p.id} className={`bp-kind bp-k-${p.kind}`} dir="auto" title={label(p)}>
                              {label(p)}
                            </span>
                          ))}
                        </span>
                      </>
                    ) : training ? (
                      <b className="bd-dcard-title">{training.title || t("board.untitled")}</b>
                    ) : (
                      <b className="bd-dcard-title bd-ev-empty">{emptyText(s, t)}</b>
                    ))}
                  {names && <span className="bd-dcard-meta">{names}</span>}
                  {levels.length > 0 ? null : minutes ? (
                    <span className="bd-dcard-meta">
                      {minutes} {t("plan.min")}
                    </span>
                  ) : stats ? (
                    <span className="bd-dcard-meta">{stats}</span>
                  ) : null}
                  <DeviceLine occ={s} athleteId={feedbackAthlete?.id} />
                  <TestChip occ={s} onOpen={onTest} />
                  <span className="bd-dcard-tags">
                    {s.postponedFrom ? <PostponedTag occ={s} /> : s.status === "moved" && <span className="bd-tag">{t("board.moved")}</span>}
                    {s.status === "cancelled" && <span className="bd-tag">{t("board.cancelled")}</span>}
                    {s.status === "extra" && !s.personal && <span className="bd-tag">{t("board.extra")}</span>}
                    {s.personal && <span className="bd-tag">{t("board.personalSession")}</span>}
                    {s.myPlan?.mode === "adapted" && <span className="bd-tag bd-tag-accent">{`${t("board.adapted")} ${s.myPlan.scale ?? 100}%`}</span>}
                    {s.myPlan?.mode === "replaced" && <span className="bd-tag bd-tag-accent">{t("board.ownWorkout")}</span>}
                    {!athleteView && !!s.adaptations?.length && <span className="bd-tag bd-tag-accent">{`${s.adaptations.length} ${t("board.adaptationsShort")}`}</span>}
                    {s.report?.status && (athleteView || !canFeedback(s)) && <span className="bd-tag bd-tag-accent">{t(`board.exec.${s.report.status}`)}</span>}
                    {!athleteView && athletesRpe(s) && <span className="bd-tag bd-tag-accent">{`${t("fb.athletesRpe")} ${athletesRpe(s)!.avg}`}</span>}
                    <FeedbackChip occ={s} athlete={feedbackAthlete} onOpen={onFeedback} />
                  </span>
                </button>
              );
            })}

            {dayGhosts.map((g) => (
              <GhostItem key={g.id} g={g} onOpen={onOpen} className="bd-dcard" />
            ))}

            {dayActs.map((a) => (
              <div key={a.id} onClick={(e) => e.stopPropagation()}>
                <UnplannedItem act={a} onAdopt={(x) => onAdoptActivity?.(x)} onIgnore={(x) => onIgnoreActivity?.(x)} />
              </div>
            ))}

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

            {empty && (
              <div className="bd-card-empty">
                <Plus size={18} />
                <span>{t("board.dayAddHint")}</span>
              </div>
            )}
            </div>
          </section>
        );
      })}
      {addAt && (
        <div className="bd-addmenu" role="menu" style={{ left: addAt.x, top: addAt.y }}>
          <small>
            {t(`day.full.${addAt.day.getDay()}`)} {addAt.day.getDate()}.{addAt.day.getMonth() + 1}
          </small>
          <button
            role="menuitem"
            onClick={() => {
              setAddAt(null);
              onAddSession(addAt.day);
            }}
          >
            <Plus size={14} /> {t("view.addWorkout")}
          </button>
          <button
            role="menuitem"
            onClick={() => {
              setAddAt(null);
              onAddEvent(addAt.day);
            }}
          >
            <CalendarPlus size={14} /> {t("ev.new")}
          </button>
        </div>
      )}
    </div>
  );
}
