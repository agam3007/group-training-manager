import { Spinner } from "@/components/shared/Spinner";
import { useEffect, useRef, useState } from "react";
import { Bandage, Check, ClipboardList, Clock, FileCheck, MessageSquare, Save, Timer, X } from "lucide-react";
import type { Athlete, AttendanceReason, AttendanceStatus, ExecutionStatus } from "@/shared/types";
import type { CalendarEvent } from "@/shared/types/calendarEvent";
import type { Note } from "@/shared/types/note";
import { getAthleteGroupsByGroupId } from "@/api/athleteGroup";
import { getAthlete } from "@/api/athlete";
import { getEventAttendance, recordBulkAttendance } from "@/api/attendance";
import { getSessionReport, removeSessionReport, setSessionReport } from "@/api/sessions";
import { createNote, getNotesByTarget, updateNote } from "@/api/notes";
import { useLang } from "@/i18n/LanguageContext";
import CoachingPlan from "@/components/coachingPlan/CoachingPlan";
import CameAnyway from "./CameAnyway";
import { getGroup } from "@/api/group";
import { getSessionSplit } from "@/api/sessions";
import { comesTo } from "@/components/groups/AttendDays/attendDays";
import "./AttendanceSession.css";

// null = not marked yet. Only marked athletes are saved.
type Mark = AttendanceStatus | null;

const timeFmt: Intl.DateTimeFormatOptions = { hour: "2-digit", minute: "2-digit", hour12: false };
const LONG_PRESS_MS = 400;
const REASONS: AttendanceReason[] = ["sick", "injured", "travel", "other"];
const EXECUTION: ExecutionStatus[] = ["done", "partial", "modified", "not_done"];

// Session-level notes are stored as notes on the EVENT, told apart by title.
const ACTUAL_TITLE = "actual-workout";
const SESSION_NOTE_TITLE = "session-note";

interface Props {
  event: CalendarEvent;
  /** saved = true when attendance was stored (caller refreshes) */
  onClose: (saved: boolean) => void;
}

export default function AttendanceSession({ event, onClose }: Props) {
  const { t } = useLang();

  const [athletes, setAthletes] = useState<Athlete[]>([]);
  // members not expected today (they come on other days): listed below, "came anyway" adds them
  const [others, setOthers] = useState<Athlete[]>([]);
  const [marks, setMarks] = useState<Record<string, Mark>>({});
  const [reasons, setReasons] = useState<Record<string, AttendanceReason | undefined>>({});
  const [execution, setExecution] = useState<ExecutionStatus | null>(null);
  const [hadReport, setHadReport] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(false);

  const [actualText, setActualText] = useState("");
  const [sessionText, setSessionText] = useState("");
  const savedNotes = useRef<{ actual?: Note; session?: Note }>({});

  const [noteFor, setNoteFor] = useState<Athlete | null>(null);
  const [noteText, setNoteText] = useState("");
  const pressTimer = useRef<ReturnType<typeof setTimeout>>(undefined);

  const planned = event.plannedTraining;
  const start = new Date(event.startTime);
  const end = new Date(event.endTime);
  const now = new Date();
  const isLive = start <= now && now < end;

  useEffect(() => {
    (async () => {
      try {
        const links: { athleteId: string }[] = event.groupId ? await getAthleteGroupsByGroupId(event.groupId) : [];
        const loaded: Athlete[] = await Promise.all(links.map((l) => getAthlete(l.athleteId)));
        // the athletes' days and this session's one-time changes are secondary: without them everyone is listed
        const [group, split] = event.groupId
          ? await Promise.all([getGroup(event.groupId).catch(() => null), getSessionSplit(event.id).catch(() => null)])
          : [null, null];

        // Re-opening a saved session: show what was already recorded
        const [existing, notes, report] = await Promise.all([
          getEventAttendance(event.id),
          getNotesByTarget("EVENT", event.id),
          getSessionReport(event.id).catch(() => null),
        ]);
        setExecution(report?.status ?? null);
        setHadReport(!!report);
        setMarks(Object.fromEntries(existing.map((a) => [a.athleteId, a.status])));
        const markedIds = new Set(existing.map((a) => a.athleteId));
        const expected = (a: Athlete) => markedIds.has(a.id) || !group?.id || comesTo(group, split, a.id, { id: event.id, startTime: new Date(event.startTime).toISOString() });
        setAthletes(loaded.filter(expected));
        setOthers(loaded.filter((a) => !expected(a)));
        setReasons(Object.fromEntries(existing.filter((a) => a.reason).map((a) => [a.athleteId, a.reason])));

        savedNotes.current = {
          actual: notes.find((n) => n.title === ACTUAL_TITLE),
          session: notes.find((n) => n.title === SESSION_NOTE_TITLE),
        };
        setActualText(savedNotes.current.actual?.description ?? "");
        setSessionText(savedNotes.current.session?.description ?? "");
      } catch (err) {
        console.error("Failed to load attendance session:", err);
        setError(true);
      } finally {
        setLoading(false);
      }
    })();
  }, [event.id, event.groupId, event.startTime]);

  // Esc closes the popup
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && !noteFor && onClose(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, noteFor]);

  const total = athletes.length;
  const marked = athletes.filter((a) => marks[a.id]).length;

  const setMark = (id: string, status: AttendanceStatus) =>
    setMarks((prev) => ({ ...prev, [id]: prev[id] === status ? null : status }));

  const markAll = (status: AttendanceStatus) => setMarks(Object.fromEntries(athletes.map((a) => [a.id, status])));

  const startPress = (a: Athlete) => {
    pressTimer.current = setTimeout(() => setNoteFor(a), LONG_PRESS_MS);
  };
  const cancelPress = () => clearTimeout(pressTimer.current);

  const saveAthleteNote = async () => {
    if (noteFor && noteText.trim()) {
      try {
        await createNote({
          title: event.title,
          description: noteText.trim(),
          category: "Athlete",
          targetType: "ATHLETE",
          targetId: noteFor.id,
        });
      } catch (err) {
        console.error("Failed to save note:", err);
      }
    }
    setNoteFor(null);
    setNoteText("");
  };

  const upsertSessionNote = async (existing: Note | undefined, title: string, category: string, text: string) => {
    const value = text.trim();
    if (existing) {
      if (value !== existing.description) await updateNote(existing.id, { description: value });
    } else if (value) {
      await createNote({ title, description: value, category, targetType: "EVENT", targetId: event.id });
    }
  };

  const save = async () => {
    setSaving(true);
    setError(false);
    try {
      const records = athletes
        .filter((a) => marks[a.id])
        .map((a) => {
          const status = marks[a.id] as AttendanceStatus;
          return { athleteId: a.id, status, reason: status === "EXCUSED" ? reasons[a.id] : undefined, isVerified: true };
        });
      await recordBulkAttendance(event.id, records);
      if (execution) await setSessionReport(event.id, { status: execution });
      else if (hadReport) await removeSessionReport(event.id);
      await upsertSessionNote(savedNotes.current.actual, ACTUAL_TITLE, "Technical", actualText);
      await upsertSessionNote(savedNotes.current.session, SESSION_NOTE_TITLE, "General", sessionText);
      onClose(true);
    } catch (err) {
      console.error("Failed to save attendance:", err);
      setError(true);
      setSaving(false);
    }
  };

  const initials = (name: string) =>
    name
      .trim()
      .split(/\s+/)
      .map((p) => p[0])
      .join("")
      .slice(0, 2);

  return (
    <div className="as-overlay" onClick={() => onClose(false)}>
      <div className="as-dialog" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true">
        <div className="as-header">
          <div>
            <h2>{event.title}</h2>
            <div className="as-meta">
              <span>
                <Clock size={14} />
                {start.toLocaleTimeString([], timeFmt)}–{end.toLocaleTimeString([], timeFmt)}
              </span>
              {isLive && (
                <span className="as-live">
                  <span className="as-live-dot" />
                  {t("poolside.live")}
                </span>
              )}
            </div>
          </div>
          <button className="as-close" onClick={() => onClose(false)} aria-label={t("poolside.cancel")}>
            <X size={20} />
          </button>
        </div>

        {loading ? (
          <div className="as-message"><Spinner label={t("poolside.loading")} /></div>
        ) : (
          <div className="as-body">
            <section className="as-athletes">
              <div className="as-quick">
                <button className="as-all-here" onClick={() => markAll("ATTENDED")}>
                  <Check size={14} /> {t("poolside.allHere")}
                </button>
                <button className="as-all-out" onClick={() => markAll("MISSED")}>
                  <X size={14} /> {t("poolside.allOut")}
                </button>
              </div>

              <div className="as-list">
                {athletes.length === 0 && <div className="as-empty">{t("poolside.noAthletes")}</div>}
                {athletes.map((a) => {
                  const mark = marks[a.id];
                  const cls = mark === "ATTENDED" || mark === "LATE" ? "here" : mark === "MISSED" ? "out" : mark === "EXCUSED" ? "excused" : "";
                  return (
                    <div key={a.id}>
                    <div
                      className={`as-row ${cls}`}
                      onPointerDown={() => startPress(a)}
                      onPointerUp={cancelPress}
                      onPointerLeave={cancelPress}
                      onContextMenu={(e) => {
                        e.preventDefault();
                        setNoteFor(a);
                      }}
                    >
                      <div className="as-avatar">{initials(a.name)}</div>
                      <div className="as-info">
                        <div className="as-name">{a.name}</div>
                        {a.injured && a.injuryType && <div className="as-sub">{a.injuryType}</div>}
                      </div>
                      {a.injured && (
                        <span className="as-flag">
                          <Bandage size={14} />
                          {t("poolside.injury")}
                        </span>
                      )}
                      <button
                        className="as-note-btn"
                        onClick={() => setNoteFor(a)}
                        title={t("poolside.quickNote")}
                        aria-label={t("poolside.quickNote")}
                      >
                        <MessageSquare size={16} />
                      </button>
                      <div className="as-actions">
                        <button
                          className={`as-act yes${mark === "ATTENDED" ? " active" : ""}`}
                          onClick={() => setMark(a.id, "ATTENDED")}
                          aria-label={t("poolside.here")}
                        >
                          <Check size={18} />
                        </button>
                        <button
                          className={`as-act late${mark === "LATE" ? " active" : ""}`}
                          onClick={() => setMark(a.id, "LATE")}
                          title={t("poolside.late")}
                          aria-label={t("poolside.late")}
                        >
                          <Timer size={16} />
                        </button>
                        <button
                          className={`as-act exc${mark === "EXCUSED" ? " active" : ""}`}
                          onClick={() => setMark(a.id, "EXCUSED")}
                          title={t("poolside.excused")}
                          aria-label={t("poolside.excused")}
                        >
                          <FileCheck size={16} />
                        </button>
                        <button
                          className={`as-act no${mark === "MISSED" ? " active" : ""}`}
                          onClick={() => setMark(a.id, "MISSED")}
                          aria-label={t("poolside.out")}
                        >
                          <X size={18} />
                        </button>
                      </div>
                    </div>
                    {mark === "EXCUSED" && (
                      <div className="as-reasons">
                        {REASONS.map((r) => (
                          <button
                            key={r}
                            className={`as-chip${reasons[a.id] === r ? " active" : ""}`}
                            onClick={() => setReasons((prev) => ({ ...prev, [a.id]: prev[a.id] === r ? undefined : r }))}
                          >
                            {t(`poolside.reason.${r}`)}
                          </button>
                        ))}
                      </div>
                    )}
                    </div>
                  );
                })}
              </div>
              <CameAnyway
                others={others}
                onAdd={(a) => {
                  setOthers((o) => o.filter((x) => x.id !== a.id));
                  setAthletes((list) => [...list, a]);
                  setMarks((m) => ({ ...m, [a.id]: "ATTENDED" }));
                }}
              />
            </section>

            <section className="as-session">
              <div className="as-card">
                <div className="as-card-title">
                  <ClipboardList size={16} />
                  {t("poolside.planned")}
                </div>
                {planned ? (
                  <>
                    <div className="as-planned-name">{planned.title}</div>
                    {planned.description && <div className="as-planned-text">{planned.description}</div>}
                    <CoachingPlan plan={planned} />
                  </>
                ) : (
                  <div className="as-muted">{t("poolside.noPlan")}</div>
                )}
              </div>

              <div className="as-field">
                <div className="as-field-head">
                  <label>{t("poolside.execution")}</label>
                </div>
                <div className="as-exec">
                  {EXECUTION.map((x) => (
                    <button
                      key={x}
                      className={`as-chip as-chip-lg${execution === x ? " active" : ""}`}
                      onClick={() => setExecution((prev) => (prev === x ? null : x))}
                    >
                      {t(`poolside.exec.${x}`)}
                    </button>
                  ))}
                </div>
              </div>

              <div className="as-field">
                <div className="as-field-head">
                  <label htmlFor="as-actual">{t("poolside.actual")}</label>
                  {planned?.description && (
                    <button className="as-link" onClick={() => setActualText(planned.description)}>
                      {t("poolside.asPlanned")}
                    </button>
                  )}
                </div>
                <textarea
                  id="as-actual"
                  rows={4}
                  value={actualText}
                  onChange={(e) => setActualText(e.target.value)}
                  placeholder={t("poolside.actualPlaceholder")}
                />
              </div>

              <div className="as-field">
                <div className="as-field-head">
                  <label htmlFor="as-notes">{t("poolside.sessionNotes")}</label>
                </div>
                <textarea
                  id="as-notes"
                  rows={3}
                  value={sessionText}
                  onChange={(e) => setSessionText(e.target.value)}
                  placeholder={t("poolside.sessionNotesPlaceholder")}
                />
              </div>
            </section>
          </div>
        )}

        <div className="as-footer">
          {error && <span className="as-error">{t("poolside.saveFailed")}</span>}
          <button className="as-btn-quiet" onClick={() => onClose(false)}>
            {t("poolside.cancel")}
          </button>
          <button className="as-btn-primary" onClick={save} disabled={saving || loading || marked === 0}>
            <Save size={16} />
            {t("poolside.save")} ({marked}/{total})
          </button>
        </div>

        {noteFor && (
          <div className="as-note-bg" onClick={() => setNoteFor(null)}>
            <div className="as-note-sheet" onClick={(e) => e.stopPropagation()}>
              <h4>
                {t("poolside.quickNote")} — {noteFor.name}
              </h4>
              <div className="as-muted">{t("poolside.noteHint")}</div>
              <textarea
                rows={2}
                value={noteText}
                onChange={(e) => setNoteText(e.target.value)}
                placeholder={t("poolside.notePlaceholder")}
                autoFocus
              />
              <div className="as-note-actions">
                <button
                  className="as-btn-quiet"
                  onClick={() => {
                    setNoteFor(null);
                    setNoteText("");
                  }}
                >
                  {t("poolside.cancel")}
                </button>
                <button className="as-btn-primary" onClick={saveAthleteNote}>
                  {t("poolside.save")}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
