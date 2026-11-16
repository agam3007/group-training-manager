import { useEffect, useState } from "react";
import { CalendarClock, ClipboardCheck, Flag, Pencil, Plus, RotateCcw, Trash2, X, XCircle } from "lucide-react";
import type { GoalEvent, GoalKind, GoalPriority, Group, SessionOccurrence, Training } from "@/shared/types";
import { cancelSession, createExtraSession, moveSession, removeSessionException, setSessionWorkout } from "@/api/sessions";
import type { AthletePlanBody } from "@/api/sessions";
import { getAthleteGroupsByGroupId } from "@/api/athleteGroup";
import { createGoal, deleteGoal, updateGoal } from "@/api/goals";
import type { GoalInput } from "@/api/goals";
import { useLang } from "@/i18n/LanguageContext";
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
        {occ.note && <div className="bd-note">{occ.note}</div>}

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

interface GoalDialogProps {
  groups: Group[];
  athletes: { id: string; name: string }[];
  /** set = edit (with delete) */
  goal?: GoalEvent;
  defaultDate: string; // YYYY-MM-DD
  /** "g:<id>" | "a:<id>" | "" */
  defaultOwner?: string;
  onClose: () => void;
  onSaved: () => void;
}

const KINDS: GoalKind[] = ["race", "test", "camp", "goal"];
const PRIORITIES: GoalPriority[] = ["A", "B", "C"];
const GOAL_SPORTS = ["", "triathlon", "swim", "bike", "run"] as const;

/** Create / edit a race, test, camp or goal of a group or an athlete (doc 18 §6). */
export function GoalDialog({ groups, athletes, goal, defaultDate, defaultOwner, onClose, onSaved }: GoalDialogProps) {
  const { t } = useLang();
  const [kind, setKind] = useState<GoalKind>(goal?.kind ?? "race");
  const [priority, setPriority] = useState<GoalPriority>(goal?.priority ?? "B");
  const [title, setTitle] = useState(goal?.title ?? "");
  const [date, setDate] = useState(goal?.date ?? defaultDate);
  const [endDate, setEndDate] = useState(goal?.endDate ?? "");
  const [owner, setOwner] = useState(
    goal ? `${goal.ownerType === "group" ? "g" : "a"}:${goal.ownerId}` : defaultOwner || (groups[0] ? `g:${groups[0].id}` : "")
  );
  const [sport, setSport] = useState<string>(goal?.sport ?? "");
  const [location, setLocation] = useState(goal?.location ?? "");
  const [distance, setDistance] = useState(goal?.distance ?? "");
  const [target, setTarget] = useState(goal?.target ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);

  const save = async () => {
    if (!title.trim() || !date || !owner || (endDate && endDate < date)) {
      setError(true);
      return;
    }
    setBusy(true);
    setError(false);
    const body: GoalInput = {
      kind,
      priority: kind === "race" ? priority : undefined,
      title: title.trim(),
      date,
      endDate: endDate && endDate !== date ? endDate : undefined,
      sport: (sport || undefined) as GoalEvent["sport"],
      location: location.trim() || undefined,
      distance: distance.trim() || undefined,
      target: target.trim() || undefined,
      ownerType: owner.startsWith("g:") ? "group" : "athlete",
      ownerId: owner.slice(2),
      plan: goal?.plan,
      review: goal?.review,
      done: goal?.done,
    };
    try {
      if (goal) await updateGoal(goal.id, body);
      else await createGoal(body);
      onSaved();
    } catch {
      setError(true);
      setBusy(false);
    }
  };

  const remove = async () => {
    if (!goal) return;
    setBusy(true);
    try {
      await deleteGoal(goal.id);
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
          <Flag size={20} className="bd-dlg-icon" />
          <div className="bd-dlg-title">{goal ? t("goal.editTitle") : t("goal.newTitle")}</div>
          <button className="bd-icon-btn" onClick={onClose} aria-label={t("board.close")}>
            <X size={16} />
          </button>
        </div>

        <div className="bd-adapt-modes">
          {KINDS.map((k) => (
            <label key={k} className={kind === k ? "sel" : ""}>
              <input type="radio" checked={kind === k} onChange={() => setKind(k)} />
              {t(`goal.kind.${k}`)}
            </label>
          ))}
        </div>
        {kind === "race" && (
          <div className="bd-adapt-modes">
            {PRIORITIES.map((p) => (
              <label key={p} className={priority === p ? "sel" : ""}>
                <input type="radio" checked={priority === p} onChange={() => setPriority(p)} />
                {t(`goal.priority.${p}`)}
              </label>
            ))}
          </div>
        )}

        <input className="bd-text" placeholder={t("goal.titlePlaceholder")} value={title} onChange={(e) => setTitle(e.target.value)} autoFocus />
        <div className="bd-fields bd-fields-row">
          <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          {(kind === "camp" || endDate) && (
            <>
              <span>–</span>
              <input type="date" value={endDate} min={date} onChange={(e) => setEndDate(e.target.value)} />
            </>
          )}
        </div>

        <label className="bd-field">
          <span>{t("goal.owner")}</span>
          <select value={owner} onChange={(e) => setOwner(e.target.value)}>
            <optgroup label={t("board.group")}>
              {groups.map((g) => (
                <option key={g.id} value={`g:${g.id}`}>
                  {g.name}
                </option>
              ))}
            </optgroup>
            <optgroup label={t("board.forAthlete")}>
              {athletes.map((a) => (
                <option key={a.id} value={`a:${a.id}`}>
                  {a.name}
                </option>
              ))}
            </optgroup>
          </select>
        </label>
        <label className="bd-field">
          <span>{t("goal.sport")}</span>
          <select value={sport} onChange={(e) => setSport(e.target.value)}>
            {GOAL_SPORTS.map((sp) => (
              <option key={sp} value={sp}>
                {sp ? t(`group.sport.${sp === "triathlon" ? "triathlon" : sp}`) : "—"}
              </option>
            ))}
          </select>
        </label>
        <input className="bd-text" placeholder={t("goal.location")} value={location} onChange={(e) => setLocation(e.target.value)} />
        <input className="bd-text" placeholder={t("goal.distance")} value={distance} onChange={(e) => setDistance(e.target.value)} />
        <input className="bd-text" placeholder={t("goal.target")} value={target} onChange={(e) => setTarget(e.target.value)} />

        {error && <div className="bd-error">{t("board.error")}</div>}
        <div className="bd-dlg-actions">
          <button className="bd-btn bd-btn-primary" disabled={busy} onClick={save}>
            {goal ? t("common.save") : t("board.create")}
          </button>
          {goal && (
            <button className="bd-btn bd-btn-danger" disabled={busy} onClick={remove}>
              <Trash2 size={15} /> {t("common.delete")}
            </button>
          )}
          <button className="bd-btn" onClick={onClose}>
            {t("board.close")}
          </button>
        </div>
      </div>
    </div>
  );
}
