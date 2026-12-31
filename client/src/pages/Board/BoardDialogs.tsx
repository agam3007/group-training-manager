import { useEffect, useRef, useState } from "react";
import { Ban, CalendarClock, ClipboardCheck, Pencil, Plus, RotateCcw, Trash2, X } from "lucide-react";
import type { Group, SessionOccurrence, TimeOfDay, Training, TrainingType, WatchLink } from "@/shared/types";
import { cancelSession, createExtraSession, moveSession, removeSessionException, setSessionWorkout, updateExtraSession } from "@/api/sessions";
import type { AthletePlanBody } from "@/api/sessions";
import { getAthleteGroupsByGroupId } from "@/api/athleteGroup";
import { useLang } from "@/i18n/LanguageContext";
import { FeedbackForm, type FeedbackAthlete } from "./SessionFeedback";
import { WatchRow } from "./Watch";
import { TestChip, TestResultDialog } from "./TestResult";
import SessionBuilder from "./SessionBuilder";
import CoachingPlan from "@/components/coachingPlan/CoachingPlan";
import { asSport, athletesRpe, canFeedback, fmtTime, fromInputs, toDateInput, toTimeInput, todRange, whenText } from "./boardUtils";
import TimeOfDayPicker from "./TimeOfDayPicker";
import SportPicker from "./SportPicker";
import DuplicateSession from "./DuplicateSession";

interface SessionDialogProps {
  occ: SessionOccurrence;
  onClose: () => void;
  onChanged: () => void;
  onOpenAttendance: (occ: SessionOccurrence) => void;
  /** the full editor on one column's workout; `save` puts the result back. "performed": writing what was done instead */
  onOpenEditor: (training: Training, save: (tr: Training) => Promise<void>, as?: "performed") => void;
  /** saved workouts, for the library in the window */
  trainings: Training[];
  /** every athlete (id + name), to label the group's members */
  athletes: { id: string; name: string }[];
  onSavePlan: (occ: SessionOccurrence, athleteId: string, body: AthletePlanBody) => Promise<void>;
  onRemovePlan: (occ: SessionOccurrence, athleteId: string) => Promise<void>;
  /** "replaced" needs the athlete's own workout: the board opens the editor */
  onWritePlanWorkout: (occ: SessionOccurrence, athleteId: string, note?: string) => void;
  /** the session's group (levels, lanes); unset for a personal session */
  group?: Group;
  /** refresh the board's data while this dialog stays open */
  onReload: () => void;
  /** refresh the groups (lanes or a level made permanent) */
  onGroupChanged: () => void;
  /** the week's sessions on the board (a one-time move of an athlete to another session of the week) */
  sessions?: SessionOccurrence[];
  /** the filtered athlete: feedback on a group session is about them */
  feedbackAthlete?: FeedbackAthlete;
  /** athlete view: the athlete's watch link (a coming session shows whether it is on the watch) */
  watchLink?: WatchLink;
}

/** Attendance and feedback open this long before the start (the coach takes attendance poolside). */
const STARTS_SOON_MS = 15 * 60 * 1000;

/**
 * One session: a wide window with the workout builder (a column per level, the pool lanes for a swim session) and the
 * library on the side; the day/time editable in the header, cancel as a small header button. Notes, adaptations and
 * feedback sit under the builder. Attendance and feedback only show once the session is about to start.
 */
export function SessionDialog({
  occ,
  onClose,
  onChanged,
  onOpenAttendance,
  onOpenEditor,
  trainings,
  athletes,
  onSavePlan,
  onRemovePlan,
  onWritePlanWorkout,
  group,
  onReload,
  onGroupChanged,
  sessions,
  feedbackAthlete,
  watchLink,
}: SessionDialogProps) {
  const { t } = useLang();
  const start = new Date(occ.startTime);
  const end = new Date(occ.endTime);
  // a personal session with no exact hour counts from the start of its day
  const dayStart = new Date(start);
  dayStart.setHours(0, 0, 0, 0);
  const started = (occ.timeOfDay ? dayStart.getTime() : start.getTime() - STARTS_SOON_MS) <= Date.now();
  const live = occ.status !== "cancelled" && !occ.source;
  /** regular and moved sessions get an exception; a one-time session is simply re-timed */
  const canRetime = (occ.status === "regular" || occ.status === "moved" || occ.status === "extra") && !occ.source;
  const canCancel = (occ.status === "regular" || occ.status === "moved") && !occ.source;

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const [dupDone, setDupDone] = useState(0); // copies just made of this session

  // ---- day / time, edited in the header ----
  const [whenOpen, setWhenOpen] = useState(false);
  const [date, setDate] = useState(toDateInput(start));
  const [from, setFrom] = useState(toTimeInput(start));
  const [to, setTo] = useState(toTimeInput(end));
  // personal one-time sessions can have a part of the day instead of an hour
  const canUntime = !!occ.personal && occ.status === "extra" && !occ.source;
  const [tod, setTod] = useState<TimeOfDay | "">(occ.timeOfDay ?? "");
  const [minutes, setMinutes] = useState(Math.round((end.getTime() - start.getTime()) / 60000));

  // ---- the sport of a one-time session, until its workout is written (the workout's sport wins then) ----
  const canSport = live && occ.status === "extra" && !occ.plannedTraining;
  const [sports, setSports] = useState<TrainingType[]>(occ.sports ?? []);
  const [seenSports, setSeenSports] = useState(occ.sports);
  if (seenSports !== occ.sports) {
    // the board reloaded this session: follow what was saved
    setSeenSports(occ.sports);
    setSports(occ.sports ?? []);
  }
  const saveSports = async (next: TrainingType[]) => {
    setSports(next);
    setError(false);
    try {
      await updateExtraSession(occ.id, start, end, undefined, next);
      onReload();
    } catch {
      setError(true);
      setSports(occ.sports ?? []);
    }
  };
  const openWhen = () => {
    setDate(toDateInput(start));
    setFrom(toTimeInput(start));
    setTo(toTimeInput(end));
    setTod(occ.timeOfDay ?? "");
    setMinutes(Math.round((end.getTime() - start.getTime()) / 60000));
    setAsk(null);
    setWhenOpen((o) => !o);
  };

  // ---- cancel (or delete a one-time session): a small confirm under the header button ----
  const [ask, setAsk] = useState<"cancel" | "delete" | null>(null);
  const [reason, setReason] = useState("");
  const askRef = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!ask) return;
    const onDown = (e: MouseEvent) => {
      if (askRef.current && !askRef.current.contains(e.target as Node)) setAsk(null);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [ask]);

  // ---- personal adaptations (group sessions only) ----
  const showAdaptations = !occ.personal && occ.status !== "cancelled" && !!occ.groupId;
  const [members, setMembers] = useState<string[]>([]);
  const [testOpen, setTestOpen] = useState(false);
  const [adding, setAdding] = useState(false);
  const [planAthlete, setPlanAthlete] = useState("");
  const [planMode, setPlanMode] = useState<"adapted" | "replaced">("adapted");
  const [planScale, setPlanScale] = useState(80);
  const [planNote, setPlanNote] = useState("");
  const nameOf = (id: string) => athletes.find((a) => a.id === id)?.name ?? id;

  useEffect(() => {
    if (!showAdaptations) return;
    getAthleteGroupsByGroupId(occ.groupId)
      .then((links: { athleteId: string }[]) => setMembers(links.map((l) => l.athleteId)))
      .catch(() => setMembers([]));
  }, [occ.groupId, showAdaptations]);

  const savePlan = async () => {
    if (!planAthlete) return;
    if (planMode === "replaced") {
      onWritePlanWorkout(occ, planAthlete, planNote || undefined);
      return;
    }
    setBusy(true);
    try {
      await onSavePlan(occ, planAthlete, { mode: "adapted", scale: planScale, note: planNote || undefined });
      setAdding(false);
      setPlanAthlete("");
      setPlanNote("");
    } finally {
      setBusy(false);
    }
  };

  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setError(false);
    try {
      await fn();
      onChanged();
    } catch {
      setError(true);
      setBusy(false);
    }
  };

  const applyMove = () =>
    run(() => {
      if (canUntime && tod) {
        const r = todRange(fromInputs(date, "00:00"), tod, minutes);
        if (tod === occ.timeOfDay && r.start.getTime() === start.getTime() && r.end.getTime() === end.getTime()) return Promise.resolve();
        return updateExtraSession(occ.id, r.start, r.end, tod);
      }
      const s = fromInputs(date, from);
      const e = fromInputs(date, to);
      if (e <= s) return Promise.reject(new Error("bad range"));
      if (!occ.timeOfDay && s.getTime() === start.getTime() && e.getTime() === end.getTime()) return Promise.resolve();
      return occ.status === "extra" ? updateExtraSession(occ.id, s, e, occ.timeOfDay ? null : undefined) : moveSession(occ.id, s, e);
    });

  const dayName = t(`day.full.${start.getDay()}`);
  const heading = occ.title ? `${occ.groupName} — ${occ.title}` : occ.groupName;
  const when = (
    <>
      {dayName}{" "}
      <bdi dir="ltr">
        {start.getDate()}.{start.getMonth() + 1}
      </bdi>
      {" · "}
      {occ.timeOfDay ? whenText(occ, t) : <bdi dir="ltr">{whenText(occ, t)}</bdi>}
    </>
  );
  const adaptCount = occ.adaptations?.length ?? 0;
  const plan = occ.plannedTraining;
  const hasPlan = !!plan && !!(plan.goal || plan.skills || plan.emphasis || plan.successCriteria || plan.levels?.length || plan.audience);

  const header = (
    <div className="sd-top">
        <div className="sd-head">
          <div className="sd-title">
            <b>{heading}</b>
            {canRetime ? (
              <button className={`sd-when${whenOpen ? " on" : ""}`} onClick={openWhen} title={t("sd.when")} aria-expanded={whenOpen}>
                {when} <Pencil size={12} />
              </button>
            ) : (
              <span className="sd-when-text">{when}</span>
            )}
            {canSport && <SportPicker value={sports} onChange={saveSports} />}
          </div>
          <span className="sd-head-end">
            {live && (
              <DuplicateSession
                occ={occ}
                onDone={(n) => {
                  setDupDone(n);
                  onReload();
                }}
              />
            )}
            {(occ.status === "moved" || occ.status === "cancelled") && !occ.source && (
              <button className="bd-btn sd-sm" disabled={busy} onClick={() => run(() => removeSessionException(occ.id))}>
                <RotateCcw size={14} /> {t("board.restore")}
              </button>
            )}
            {(canCancel || occ.status === "extra") && (
              <span className="sd-rel" ref={askRef}>
                <button
                  className="bd-icon-btn sd-danger"
                  onClick={() => {
                    setWhenOpen(false);
                    setAsk((a) => (a ? null : canCancel ? "cancel" : "delete"));
                  }}
                  title={canCancel ? t("sd.cancelSession") : t("board.deleteExtra")}
                  aria-label={canCancel ? t("sd.cancelSession") : t("board.deleteExtra")}
                  aria-expanded={!!ask}
                >
                  {canCancel ? <Ban size={16} /> : <Trash2 size={16} />}
                </button>
                {ask && (
                  <div className="sd-pop" role="dialog">
                    <b>{ask === "cancel" ? t("sd.cancelAsk") : t("sd.deleteAsk")}</b>
                    <p>{ask === "cancel" ? t("sd.cancelDesc") : t("sd.deleteDesc")}</p>
                    {ask === "cancel" && <input className="bd-text" autoFocus placeholder={t("sd.reason")} value={reason} onChange={(e) => setReason(e.target.value)} />}
                    <div className="sd-pop-actions">
                      <button
                        className="bd-btn bd-btn-danger"
                        disabled={busy}
                        onClick={() => run(() => (ask === "cancel" ? cancelSession(occ.id, reason || undefined) : removeSessionException(occ.id)))}
                      >
                        {ask === "cancel" ? t("sd.doCancel") : t("sd.doDelete")}
                      </button>
                      <button className="bd-link" onClick={() => setAsk(null)}>
                        {t("sd.back")}
                      </button>
                    </div>
                  </div>
                )}
              </span>
            )}
            <button className="bd-icon-btn" onClick={onClose} aria-label={t("board.close")}>
              <X size={16} />
            </button>
          </span>
        </div>

        {whenOpen && (
          <div className="sd-when-edit">
            {canUntime && <TimeOfDayPicker value={tod} onChange={setTod} />}
            <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
            {canUntime && tod ? (
              <label className="bd-minutes">
                <input type="number" min={5} max={600} step={5} value={minutes} onChange={(e) => setMinutes(Number(e.target.value) || 0)} />
                <span>{t("tod.minutes")}</span>
              </label>
            ) : (
              <>
                <input type="time" value={from} onChange={(e) => setFrom(e.target.value)} />
                <span>–</span>
                <input type="time" value={to} onChange={(e) => setTo(e.target.value)} />
              </>
            )}
            <button className="bd-btn bd-btn-primary sd-sm" disabled={busy} onClick={applyMove}>
              {t("sd.move")}
            </button>
            <button className="bd-link" onClick={() => setWhenOpen(false)}>
              {t("common.cancel")}
            </button>
          </div>
        )}
        <div className="bd-dlg-badges">
          {occ.status === "moved" && occ.originalStartTime && (
            <span className="bd-chip bd-chip-warn">
              {t("board.movedFrom")}{" "}
              <bdi dir="ltr">
                {new Date(occ.originalStartTime).getDate()}.{new Date(occ.originalStartTime).getMonth() + 1} {fmtTime(occ.originalStartTime)}
              </bdi>
            </span>
          )}
          {occ.status === "cancelled" && <span className="bd-chip bd-chip-bad">{t("board.cancelled")}</span>}
          {dupDone > 0 && <span className="bd-chip bd-chip-ok">{t("dup.done").replace("{n}", String(dupDone))}</span>}
          {/* the builder already says the sport (pool / pace groups) */}
          {!live && occ.sports?.map((sp) => (
            <span key={sp} className="bd-chip bd-chip-dim">
              {t(`dv.sport.${sp}`)}
            </span>
          ))}
          {occ.personal && <span className="bd-chip bd-chip-info">{t("board.personalSession")}</span>}
          {occ.source && <span className="bd-chip bd-chip-dim">{t("board.legacyAssignment")}</span>}
          {occ.status === "extra" && !occ.personal && <span className="bd-chip bd-chip-info">{t("board.extra")}</span>}
          {occ.done && <span className="bd-chip bd-chip-ok">{t("board.attendanceDone")}</span>}
          {/* the builder picks the coach (and a substitute): here only the other staff of the session */}
          {occ.staff?.length ? (
            occ.staff
              .filter((s) => !live || s.role === "assistant")
              .map((s) => (
                <span key={s.id} className="bd-chip bd-chip-dim">
                  {s.name} · {t(`st.assign.${s.role}`)}
                  {s.substitute ? ` · ${t("cp.today")}` : ""}
                </span>
              ))
          ) : (
            !live && occ.coach && <span className="bd-chip bd-chip-dim">{occ.coach}</span>
          )}
        </div>
    </div>
  );

  const body = (
    <>

        {occ.note && <div className="bd-note">{occ.note}</div>}

        {/* a live session edits its plan in the builder */}
        {hasPlan && !live && occ.status !== "cancelled" && (
          <details className="sd-fold">
            <summary>{t("coach.title")}</summary>
            <div className="sd-fold-in">
              <CoachingPlan plan={plan} />
            </div>
          </details>
        )}

        {showAdaptations && (
          <details className="sd-fold" open={!!occ.adaptations?.length || adding}>
            <summary>
              {t("sd.adaptFoldPlain")} <small>{adaptCount ? adaptCount : t("sd.none")}</small>
            </summary>
            <div className="sd-fold-in">
              <div className="bd-adapt">
                <div className="bd-adapt-head">
                  <b>{t("board.adaptations")}</b>
                  <button className="bd-link" onClick={() => setAdding((a) => !a)}>
                    <Plus size={13} /> {t("board.addAdaptation")}
                  </button>
                </div>
                {(occ.adaptations ?? []).map((a) => (
                  <div key={a.athleteId} className="bd-adapt-row">
                    <span className="bd-adapt-name">{a.athleteName || nameOf(a.athleteId)}</span>
                    <span className="bd-adapt-what">
                      {a.mode === "adapted" ? `${t("board.adapted")} ${a.scale ?? 100}%` : `${t("board.ownWorkout")}: ${a.trainingTitle || t("board.untitled")}`}
                      {a.note ? ` · ${a.note}` : ""}
                    </span>
                    <button className="bd-icon-btn bd-icon-sm" onClick={() => onRemovePlan(occ, a.athleteId)} aria-label={t("common.delete")}>
                      <X size={12} />
                    </button>
                  </div>
                ))}
                {adding && (
                  <div className="bd-adapt-form">
                    <select value={planAthlete} onChange={(e) => setPlanAthlete(e.target.value)}>
                      <option value="">{t("board.pickAthlete")}</option>
                      {members.map((id) => (
                        <option key={id} value={id}>
                          {nameOf(id)}
                        </option>
                      ))}
                    </select>
                    <div className="bd-adapt-modes">
                      <label className={planMode === "adapted" ? "sel" : ""}>
                        <input type="radio" checked={planMode === "adapted"} onChange={() => setPlanMode("adapted")} />
                        {t("board.modeAdapted")}
                      </label>
                      <label className={planMode === "replaced" ? "sel" : ""}>
                        <input type="radio" checked={planMode === "replaced"} onChange={() => setPlanMode("replaced")} />
                        {t("board.modeReplaced")}
                      </label>
                    </div>
                    {planMode === "adapted" && (
                      <label className="bd-adapt-scale">
                        {t("board.scale")}
                        <input type="number" min={10} max={200} step={5} value={planScale} onChange={(e) => setPlanScale(Number(e.target.value))} />
                      </label>
                    )}
                    <input className="bd-text" placeholder={t("board.notePlaceholder")} value={planNote} onChange={(e) => setPlanNote(e.target.value)} />
                    <button className="bd-btn bd-btn-primary" disabled={busy || !planAthlete} onClick={savePlan}>
                      {planMode === "replaced" ? t("board.writePersonal") : t("common.save")}
                    </button>
                  </div>
                )}
                {!(occ.adaptations ?? []).length && !adding && <div className="bd-adapt-empty">{t("board.noAdaptations")}</div>}
              </div>
            </div>
          </details>
        )}

        {watchLink && !started && occ.status !== "cancelled" && !occ.source && (
          <WatchRow occ={occ} athleteId={watchLink.athleteId} link={watchLink} onChanged={onReload} />
        )}

        {occ.test && occ.status !== "cancelled" && (
          <div className="tr-row">
            <TestChip occ={occ} />
            <span className="tr-row-name">{occ.test.name}</span>
            {started && (
              <button className="bd-btn" onClick={() => setTestOpen(true)}>
                {t("tst.result")}
              </button>
            )}
          </div>
        )}
        {testOpen && (
          <TestResultDialog
            occ={occ}
            athleteId={feedbackAthlete?.id ?? (occ.personal ? occ.athleteId : undefined)}
            athletes={feedbackAthlete || occ.personal ? undefined : members.map((id) => ({ id, name: nameOf(id) }))}
            onClose={() => setTestOpen(false)}
            onSaved={onReload}
          />
        )}

        {canFeedback(occ) && (
          <details className="sd-fold" open>
            <summary>
              {t("sd.feedbackFold")}
              {feedbackAthlete && !occ.personal && <small>{feedbackAthlete.name}</small>}
              {!feedbackAthlete && athletesRpe(occ) && <small>{`${t("fb.athletesRpe")} ${athletesRpe(occ)!.avg}`}</small>}
            </summary>
            <div className="sd-fold-in">
              <FeedbackForm key={occ.id} occ={occ} athlete={feedbackAthlete} onSaved={() => onReload()} onOpenEditor={onOpenEditor} />
            </div>
          </details>
        )}

        {error && <div className="bd-error">{t("board.error")}</div>}

        <div className="bd-dlg-actions">
          <button className="bd-btn bd-btn-primary" onClick={onClose}>
            {t("sd.done")}
          </button>
          {started && occ.status !== "cancelled" && !occ.personal && (
            <button className="bd-btn" onClick={() => onOpenAttendance(occ)}>
              <ClipboardCheck size={15} /> {t("board.openAttendance")}
            </button>
          )}
        </div>
    </>
  );

  return (
    <div className="bd-overlay" onMouseDown={onClose}>
      <div className={`bd-dialog sd${live ? " sd-wide" : ""}`} onMouseDown={(e) => e.stopPropagation()} role="dialog" aria-modal="true">
        {header}
        {live ? (
          <SessionBuilder
            occ={occ}
            group={group}
            members={members}
            weekSessions={sessions}
            nameOf={nameOf}
            trainings={trainings}
            onReload={onReload}
            onGroupChanged={onGroupChanged}
            onOpenEditor={onOpenEditor}
          >
            {body}
          </SessionBuilder>
        ) : (
          <div className="sd-main">
            {occ.status !== "cancelled" && (
              <div className="bd-planned">
                <b>{t("board.workout")}</b>
                <span className="bd-planned-title">{plan ? plan.title || t("board.untitled") : t("board.noPlan")}</span>
              </div>
            )}
            {body}
          </div>
        )}
      </div>
    </div>
  );
}

interface ExtraDialogProps {
  groups: Group[];
  /** the filtered athlete: the session can be a personal one for them */
  athlete?: { id: string; name: string };
  /** "g:<groupId>" | "a:<athleteId>" | "" */
  defaultTarget?: string;
  /** Clicked slot on the board: date and start time come from it; length defaults to one hour. */
  defaultStart: Date;
  /** A library workout dropped on an empty slot: it goes onto the new session. */
  training?: Training;
  /** a personal session starts with no exact hour (added from a day card, not from an hour of the grid) */
  untimed?: boolean;
  onClose: () => void;
  onSaved: () => void;
}

/** One-time extra session for a group (not part of its recurring schedule). */
export function ExtraDialog({ groups, athlete, defaultTarget, defaultStart, training, untimed, onClose, onSaved }: ExtraDialogProps) {
  const { t } = useLang();
  const [target, setTarget] = useState(defaultTarget || (groups[0] ? `g:${groups[0].id}` : athlete ? `a:${athlete.id}` : ""));
  const [date, setDate] = useState(toDateInput(defaultStart));
  const [from, setFrom] = useState(toTimeInput(defaultStart));
  const [to, setTo] = useState(toTimeInput(new Date(defaultStart.getTime() + 60 * 60 * 1000)));
  const [title, setTitle] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  // a personal session may have only a part of the day instead of an hour (a group session always has an hour)
  const personal = target.startsWith("a:");
  const [tod, setTod] = useState<TimeOfDay | "">(untimed ? "day" : "");
  const [minutes, setMinutes] = useState(training?.duration || 60);
  const untimedNow = personal && !!tod;
  // what the session is (counted per sport in the week's load before a workout is written): a group's own sport by default
  const groupSport = (tg: string) => (tg.startsWith("g:") ? asSport(groups.find((g) => g.id === tg.slice(2))?.sport) : undefined);
  const [sports, setSports] = useState<TrainingType[]>(() => {
    const sp = training?.type ?? groupSport(target);
    return sp ? [sp] : [];
  });

  const save = async () => {
    const range = untimedNow ? todRange(fromInputs(date, "00:00"), tod as TimeOfDay, minutes) : null;
    const s = range ? range.start : fromInputs(date, from);
    const e = range ? range.end : fromInputs(date, to);
    if (!target || e <= s) {
      setError(true);
      return;
    }
    setBusy(true);
    setError(false);
    try {
      const created = await createExtraSession({
        ...(target.startsWith("a:") ? { athleteId: target.slice(2) } : { groupId: target.slice(2) }),
        startTime: s,
        endTime: e,
        title: title || undefined,
        timeOfDay: untimedNow ? (tod as TimeOfDay) : undefined,
        sports: sports.length ? sports : undefined,
      });
      if (training) await setSessionWorkout(created.id, training);
      onSaved();
    } catch {
      setError(true);
      setBusy(false);
    }
  };

  return (
    <div className="bd-overlay" onMouseDown={onClose}>
      <div className="bd-dialog" onMouseDown={(e) => e.stopPropagation()} role="dialog" aria-modal="true">
        <div className="bd-dlg-head">
          <CalendarClock size={20} className="bd-dlg-icon" />
          <div className="bd-dlg-title">{t("board.extraTitle")}</div>
          <button className="bd-icon-btn" onClick={onClose} aria-label={t("board.close")}>
            <X size={16} />
          </button>
        </div>
        <div className="bd-dlg-sub">{t("board.extraSub")}</div>
        {training && (
          <div className="bd-planned">
            <b>{t("board.workout")}</b>
            <span className="bd-planned-title">{training.title || t("board.untitled")}</span>
          </div>
        )}

        <label className="bd-field">
          <span>{t("board.group")}</span>
          <select
            value={target}
            onChange={(e) => {
              setTarget(e.target.value);
              const sp = training?.type ?? groupSport(e.target.value);
              setSports(sp ? [sp] : []);
            }}
          >
            {athlete && <option value={`a:${athlete.id}`}>{`${t("board.forAthlete")}: ${athlete.name}`}</option>}
            {groups.map((g) => (
              <option key={g.id} value={`g:${g.id}`}>
                {g.name}
              </option>
            ))}
          </select>
        </label>
        {!training && (
          <div className="bd-field bd-field-sport">
            <span>{t("sp.label")}</span>
            <SportPicker value={sports} onChange={setSports} />
          </div>
        )}
        {personal && <TimeOfDayPicker value={tod} onChange={setTod} />}
        <div className="bd-fields bd-fields-row">
          <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          {untimedNow ? (
            <label className="bd-minutes">
              <input type="number" min={5} max={600} step={5} value={minutes} onChange={(e) => setMinutes(Number(e.target.value) || 0)} />
              <span>{t("tod.minutes")}</span>
            </label>
          ) : (
            <>
              <input type="time" value={from} onChange={(e) => setFrom(e.target.value)} />
              <span>–</span>
              <input type="time" value={to} onChange={(e) => setTo(e.target.value)} />
            </>
          )}
        </div>
        {untimedNow && <div className="bd-tod-hint">{t("tod.hint")}</div>}
        <input
          className="bd-text"
          placeholder={t("board.extraName")}
          value={title}
          onChange={(e) => setTitle(e.target.value)}
        />

        {error && <div className="bd-error">{t("board.error")}</div>}
        <div className="bd-dlg-actions">
          <button className="bd-btn bd-btn-primary" disabled={busy || !target} onClick={save}>
            {t("board.create")}
          </button>
          <button className="bd-btn" onClick={onClose}>
            {t("board.close")}
          </button>
        </div>
      </div>
    </div>
  );
}
