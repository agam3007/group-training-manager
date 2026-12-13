import { useEffect, useState } from "react";
import { CalendarClock, ClipboardCheck, Pencil, Plus, RotateCcw, Trash2, X, XCircle } from "lucide-react";
import type { Group, SessionOccurrence, Training } from "@/shared/types";
import { cancelSession, createExtraSession, moveSession, removeSessionException, setSessionWorkout } from "@/api/sessions";
import type { AthletePlanBody } from "@/api/sessions";
import { getAthleteGroupsByGroupId } from "@/api/athleteGroup";
import { useLang } from "@/i18n/LanguageContext";
import WorkoutFeedback from "./WorkoutFeedback";
import { SplitPanel } from "./SplitPanel";
import CoachingPlan from "@/components/coachingPlan/CoachingPlan";
import { fmtTime, fromInputs, toDateInput, toTimeInput } from "./boardUtils";

interface SessionDialogProps {
  occ: SessionOccurrence;
  onClose: () => void;
  onChanged: () => void;
  onOpenAttendance: (occ: SessionOccurrence) => void;
  onEditWorkout: (occ: SessionOccurrence) => void;
  onRemoveWorkout: (occ: SessionOccurrence) => void;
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
}

/** Details of one session + the one-time exceptions (cancel / move). The series itself never changes. */
export function SessionDialog({
  occ,
  onClose,
  onChanged,
  onOpenAttendance,
  onEditWorkout,
  onRemoveWorkout,
  athletes,
  onSavePlan,
  onRemovePlan,
  onWritePlanWorkout,
  group,
  onReload,
}: SessionDialogProps) {
  const { t } = useLang();
  const start = new Date(occ.startTime);
  const end = new Date(occ.endTime);
  const canChange = (occ.status === "regular" || occ.status === "moved") && !occ.source;

  const [choice, setChoice] = useState<"" | "cancel" | "move">(""); // nothing preselected: a stray click must not cancel the session
  const [date, setDate] = useState(toDateInput(start));
  const [from, setFrom] = useState(toTimeInput(start));
  const [to, setTo] = useState(toTimeInput(end));
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);

  // ---- personal adaptations (group sessions only) ----
  const showAdaptations = !occ.personal && occ.status !== "cancelled" && !!occ.groupId;
  const [members, setMembers] = useState<string[]>([]);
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

  const apply = () =>
    run(() => {
      if (!choice) return Promise.resolve();
      if (choice === "cancel") return cancelSession(occ.id, note || undefined);
      const s = fromInputs(date, from);
      const e = fromInputs(date, to);
      if (e <= s) return Promise.reject(new Error("bad range"));
      return moveSession(occ.id, s, e, note || undefined);
    });

  const dayName = t(`day.full.${start.getDay()}`);
  const heading = occ.title ? `${occ.groupName} — ${occ.title}` : occ.groupName;

  return (
    <div className="bd-overlay" onMouseDown={onClose}>
      <div className="bd-dialog" onMouseDown={(e) => e.stopPropagation()} role="dialog" aria-modal="true">
        <div className="bd-dlg-head">
          <CalendarClock size={20} className="bd-dlg-icon" />
          <div className="bd-dlg-title">
            {heading} · {dayName}{" "}
            <bdi dir="ltr">
              {start.getDate()}.{start.getMonth() + 1} · {fmtTime(occ.startTime)}–{fmtTime(occ.endTime)}
            </bdi>
          </div>
          <button className="bd-icon-btn" onClick={onClose} aria-label={t("board.close")}>
            <X size={16} />
          </button>
        </div>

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
          {occ.sports?.map((sp) => (
            <span key={sp} className="bd-chip bd-chip-dim">
              {t(`dv.sport.${sp}`)}
            </span>
          ))}
          {occ.personal && <span className="bd-chip bd-chip-info">{t("board.personalSession")}</span>}
          {occ.source && <span className="bd-chip bd-chip-dim">{t("board.legacyAssignment")}</span>}
          {occ.status === "extra" && !occ.personal && <span className="bd-chip bd-chip-info">{t("board.extra")}</span>}
          {occ.done && <span className="bd-chip bd-chip-ok">{t("board.attendanceDone")}</span>}
          {occ.staff?.length ? (
            occ.staff.map((s) => (
              <span key={s.id} className="bd-chip bd-chip-dim">
                {s.name} · {t(`st.assign.${s.role}`)}
              </span>
            ))
          ) : (
            occ.coach && <span className="bd-chip bd-chip-dim">{occ.coach}</span>
          )}
        </div>

        <div className="bd-planned">
          <b>{t("board.workout")}</b>
          <span className="bd-planned-title">{occ.plannedTraining ? occ.plannedTraining.title || t("board.untitled") : t("board.noPlan")}</span>
          {occ.status !== "cancelled" && !occ.source && (
            <span className="bd-planned-actions">
              <button className="bd-link" onClick={() => onEditWorkout(occ)}>
                <Pencil size={13} /> {occ.plannedTraining ? t("board.editWorkout") : t("board.writeWorkout")}
              </button>
              {occ.plannedTraining && (
                <button className="bd-link bd-link-danger" onClick={() => onRemoveWorkout(occ)}>
                  <Trash2 size={13} /> {t("board.removeWorkout")}
                </button>
              )}
            </span>
          )}
        </div>
        {occ.plannedTraining && occ.status !== "cancelled" && <CoachingPlan plan={occ.plannedTraining} />}
        {occ.note && <div className="bd-note">{occ.note}</div>}

        {occ.plannedTraining && occ.status !== "cancelled" && !occ.source && new Date(occ.startTime).getTime() <= Date.now() && (
          <WorkoutFeedback key={occ.id} occ={occ} onChanged={onChanged} />
        )}

        {!!occ.athleteFeedback?.length && (
          <div className="bd-adapt">
            <div className="bd-adapt-head">
              <b>{t("board.athleteFeedback")}</b>
            </div>
            {occ.athleteFeedback.map((f) => (
              <div key={f.athleteId} className="bd-adapt-row">
                <span className="bd-adapt-name">{f.athleteName}</span>
                <span className="bd-adapt-what">
                  RPE {f.rpe}
                  {f.note ? ` · ${f.note}` : ""}
                </span>
              </div>
            ))}
          </div>
        )}

        {showAdaptations && group && !!group.divisions?.length && (
          <SplitPanel occ={occ} group={group} members={members} nameOf={nameOf} onReload={onReload} onWriteVariantWorkout={onWritePlanWorkout} />
        )}

        {showAdaptations && (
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
        )}

        {canChange && (
          <>
            <div className="bd-dlg-sub">{t("board.exceptionSub")}</div>
            <label className={`bd-opt ${choice === "cancel" ? "sel" : ""}`}>
              <input type="radio" checked={choice === "cancel"} onChange={() => setChoice("cancel")} />
              <span className="bd-rad" />
              <div>
                <b>
                  <XCircle size={15} /> {t("board.optCancel")}
                </b>
                <p>{t("board.optCancelDesc")}</p>
              </div>
            </label>
            <label className={`bd-opt ${choice === "move" ? "sel" : ""}`}>
              <input type="radio" checked={choice === "move"} onChange={() => setChoice("move")} />
              <span className="bd-rad" />
              <div className="bd-opt-body">
                <b>
                  <CalendarClock size={15} /> {t("board.optMove")}
                </b>
                <p>{t("board.optMoveDesc")}</p>
                {choice === "move" && (
                  <div className="bd-fields">
                    <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
                    <input type="time" value={from} onChange={(e) => setFrom(e.target.value)} />
                    <span>–</span>
                    <input type="time" value={to} onChange={(e) => setTo(e.target.value)} />
                  </div>
                )}
              </div>
            </label>
            <input
              className="bd-text"
              placeholder={t("board.notePlaceholder")}
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
          </>
        )}

        {error && <div className="bd-error">{t("board.error")}</div>}

        <div className="bd-dlg-actions">
          {canChange && choice && (
            <button className="bd-btn bd-btn-primary" disabled={busy} onClick={apply}>
              {t("board.apply")}
            </button>
          )}
          {occ.status !== "cancelled" && !occ.personal && (
            <button className="bd-btn" onClick={() => onOpenAttendance(occ)}>
              <ClipboardCheck size={15} /> {t("board.openAttendance")}
            </button>
          )}
          {(occ.status === "moved" || occ.status === "cancelled") && (
            <button className="bd-btn" disabled={busy} onClick={() => run(() => removeSessionException(occ.id))}>
              <RotateCcw size={15} /> {t("board.restore")}
            </button>
          )}
          {occ.status === "extra" && (
            <button className="bd-btn bd-btn-danger" disabled={busy} onClick={() => run(() => removeSessionException(occ.id))}>
              <Trash2 size={15} /> {t("board.deleteExtra")}
            </button>
          )}
        </div>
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
  onClose: () => void;
  onSaved: () => void;
}

/** One-time extra session for a group (not part of its recurring schedule). */
export function ExtraDialog({ groups, athlete, defaultTarget, defaultStart, training, onClose, onSaved }: ExtraDialogProps) {
  const { t } = useLang();
  const [target, setTarget] = useState(defaultTarget || (groups[0] ? `g:${groups[0].id}` : athlete ? `a:${athlete.id}` : ""));
  const [date, setDate] = useState(toDateInput(defaultStart));
  const [from, setFrom] = useState(toTimeInput(defaultStart));
  const [to, setTo] = useState(toTimeInput(new Date(defaultStart.getTime() + 60 * 60 * 1000)));
  const [title, setTitle] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);

  const save = async () => {
    const s = fromInputs(date, from);
    const e = fromInputs(date, to);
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
          <select value={target} onChange={(e) => setTarget(e.target.value)}>
            {athlete && <option value={`a:${athlete.id}`}>{`${t("board.forAthlete")}: ${athlete.name}`}</option>}
            {groups.map((g) => (
              <option key={g.id} value={`g:${g.id}`}>
                {g.name}
              </option>
            ))}
          </select>
        </label>
        <div className="bd-fields bd-fields-row">
          <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          <input type="time" value={from} onChange={(e) => setFrom(e.target.value)} />
          <span>–</span>
          <input type="time" value={to} onChange={(e) => setTo(e.target.value)} />
        </div>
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
