import { useState } from "react";
import { CalendarClock, ClipboardCheck, Pencil, RotateCcw, Trash2, X, XCircle } from "lucide-react";
import type { Group, SessionOccurrence, Training } from "@/shared/types";
import { cancelSession, createExtraSession, moveSession, removeSessionException, setSessionWorkout } from "@/api/sessions";
import { useLang } from "@/i18n/LanguageContext";
import { fmtTime, fromInputs, toDateInput, toTimeInput } from "./boardUtils";

interface SessionDialogProps {
  occ: SessionOccurrence;
  onClose: () => void;
  onChanged: () => void;
  onOpenAttendance: (occ: SessionOccurrence) => void;
  onEditWorkout: (occ: SessionOccurrence) => void;
  onRemoveWorkout: (occ: SessionOccurrence) => void;
}

/** Details of one session + the one-time exceptions (cancel / move). The series itself never changes. */
export function SessionDialog({ occ, onClose, onChanged, onOpenAttendance, onEditWorkout, onRemoveWorkout }: SessionDialogProps) {
  const { t } = useLang();
  const start = new Date(occ.startTime);
  const end = new Date(occ.endTime);
  const canChange = occ.status === "regular" || occ.status === "moved";

  const [choice, setChoice] = useState<"cancel" | "move">("cancel");
  const [date, setDate] = useState(toDateInput(start));
  const [from, setFrom] = useState(toTimeInput(start));
  const [to, setTo] = useState(toTimeInput(end));
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);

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
          {occ.status === "extra" && <span className="bd-chip bd-chip-info">{t("board.extra")}</span>}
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
          {occ.status !== "cancelled" && (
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
          {canChange && (
            <button className="bd-btn bd-btn-primary" disabled={busy} onClick={apply}>
              {t("board.apply")}
            </button>
          )}
          {occ.status !== "cancelled" && (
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
  defaultGroupId?: string;
  /** Clicked slot on the board: date and start time come from it; length defaults to one hour. */
  defaultStart: Date;
  /** A library workout dropped on an empty slot: it goes onto the new session. */
  training?: Training;
  onClose: () => void;
  onSaved: () => void;
}

/** One-time extra session for a group (not part of its recurring schedule). */
export function ExtraDialog({ groups, defaultGroupId, defaultStart, training, onClose, onSaved }: ExtraDialogProps) {
  const { t } = useLang();
  const [groupId, setGroupId] = useState(defaultGroupId ?? groups[0]?.id ?? "");
  const [date, setDate] = useState(toDateInput(defaultStart));
  const [from, setFrom] = useState(toTimeInput(defaultStart));
  const [to, setTo] = useState(toTimeInput(new Date(defaultStart.getTime() + 60 * 60 * 1000)));
  const [title, setTitle] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);

  const save = async () => {
    const s = fromInputs(date, from);
    const e = fromInputs(date, to);
    if (!groupId || e <= s) {
      setError(true);
      return;
    }
    setBusy(true);
    setError(false);
    try {
      const created = await createExtraSession({ groupId, startTime: s, endTime: e, title: title || undefined });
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
          <select value={groupId} onChange={(e) => setGroupId(e.target.value)}>
            {groups.map((g) => (
              <option key={g.id} value={g.id}>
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
          <button className="bd-btn bd-btn-primary" disabled={busy || !groupId} onClick={save}>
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
