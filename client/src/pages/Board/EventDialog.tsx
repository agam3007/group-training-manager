import { useState } from "react";
import { CalendarPlus, Trash2, X } from "lucide-react";
import type { BoardEvent, Group, StaffListItem } from "@/shared/types";
import { createEvent, deleteEvent, updateEvent } from "@/api/weekTools";
import { useLang } from "@/i18n/LanguageContext";
import { fromInputs, toDateInput, toTimeInput } from "./boardUtils";

const TYPES = ["test", "meeting", "camp", "other"] as const;

/** An item on the board that is not a training (biometric test, meeting...): time, who, companion instructor. */
export default function EventDialog({
  event,
  defaultDate,
  defaultGroupId,
  groups,
  staff,
  onClose,
  onSaved,
}: {
  event?: BoardEvent;
  defaultDate: string;
  defaultGroupId?: string;
  groups: Group[];
  staff: StaffListItem[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const { t } = useLang();
  const [type, setType] = useState(event?.type ?? "test");
  const [title, setTitle] = useState(event?.title ?? "");
  const [date, setDate] = useState(event ? toDateInput(new Date(event.startTime)) : defaultDate);
  const [from, setFrom] = useState(event ? toTimeInput(new Date(event.startTime)) : "16:30");
  const [to, setTo] = useState(event ? toTimeInput(new Date(event.endTime)) : "17:30");
  const [groupIds, setGroupIds] = useState<Set<string>>(new Set(event?.groupIds ?? (defaultGroupId ? [defaultGroupId] : [])));
  const [instructorId, setInstructorId] = useState(event?.instructorId ?? "");
  const [note, setNote] = useState(event?.note ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);

  const start = fromInputs(date, from);
  const end = fromInputs(date, to);
  const valid = title.trim() && end > start;

  const toggle = (id: string) =>
    setGroupIds((prev) => {
      const n = new Set(prev);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });

  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setError(false);
    try {
      await fn();
      onSaved();
    } catch {
      setError(true);
      setBusy(false);
    }
  };

  const save = () =>
    run(() => {
      const body = {
        type,
        title: title.trim(),
        startTime: start.toISOString(),
        endTime: end.toISOString(),
        groupIds: [...groupIds],
        athleteIds: event?.athleteIds ?? [],
        instructorId: instructorId || undefined,
        note: note.trim() || undefined,
      };
      return event ? updateEvent(event.id, body) : createEvent(body);
    });

  return (
    <div className="bd-overlay" onMouseDown={onClose}>
      <div className="bd-dialog" onMouseDown={(e) => e.stopPropagation()} role="dialog" aria-modal="true">
        <div className="bd-dlg-head">
          <CalendarPlus size={20} className="bd-dlg-icon" />
          <div className="bd-dlg-title">{event ? t("ev.edit") : t("ev.new")}</div>
          <button className="bd-icon-btn" onClick={onClose} aria-label={t("board.close")}>
            <X size={16} />
          </button>
        </div>
        <div className="bd-copy-grid">
          <label>
            <span>{t("ev.type")}</span>
            <select value={type} onChange={(e) => setType(e.target.value)}>
              {TYPES.map((x) => (
                <option key={x} value={x}>
                  {t(`ev.type.${x}`)}
                </option>
              ))}
            </select>
          </label>
          <label>
            <span>{t("ev.title")}</span>
            <input type="text" value={title} onChange={(e) => setTitle(e.target.value)} />
          </label>
          <label>
            <span>{t("ev.date")}</span>
            <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          </label>
          <label>
            <span>{t("ev.time")}</span>
            <span className="bd-copy-time">
              <input type="time" value={from} onChange={(e) => setFrom(e.target.value)} />
              <input type="time" value={to} onChange={(e) => setTo(e.target.value)} />
            </span>
          </label>
          <div className="wide">
            <span className="bd-copy-label">{t("ev.who")}</span>
            <div className="bd-copy-groups">
              {groups.map((g) => (
                <label key={g.id} className="bd-check">
                  <input type="checkbox" checked={groupIds.has(g.id)} onChange={() => toggle(g.id)} /> {g.name}
                </label>
              ))}
            </div>
          </div>
          <label>
            <span>{t("ev.instructor")}</span>
            <select value={instructorId} onChange={(e) => setInstructorId(e.target.value)}>
              <option value="">{t("ev.noInstructor")}</option>
              {staff.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            <span>{t("ev.note")}</span>
            <input type="text" value={note} onChange={(e) => setNote(e.target.value)} />
          </label>
        </div>
        {error && <div className="bd-banner bd-banner-bad">{t("pub.failed")}</div>}
        <div className="bd-dlg-actions">
          <button className="bd-btn bd-btn-primary" disabled={busy || !valid} onClick={save}>
            {t("common.save")}
          </button>
          {event && (
            <button className="bd-btn bd-btn-danger" disabled={busy} onClick={() => run(() => deleteEvent(event.id))}>
              <Trash2 size={15} /> {t("common.delete")}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
