import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Calendar, Clock, Users, Check, Pencil, Trash2, Plus } from "lucide-react";
import type { CalendarEvent } from "@/shared/types";
import AddEventModal from "./AddEventModal";
import { useLang } from "@/i18n/LanguageContext";
import "./TodayTimline.css";

interface Props {
  events: CalendarEvent[];

  onAdd: (event: CalendarEvent) => void;

  onUpdate: (event: CalendarEvent) => void;

  onDelete: (id: string) => void;

  onToggleDone: (id: string) => void;

  ghostedEvents?: CalendarEvent[];
}

const timeFmt: Intl.DateTimeFormatOptions = { hour: "2-digit", minute: "2-digit", hour12: false };

export default function TodayTimelineSchedule({
  events,
  onAdd,
  onUpdate,
  onDelete,
  onToggleDone,
}: Props) {
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<CalendarEvent | null>(null);
  const [now, setNow] = useState(() => new Date());
  const { t } = useLang();
  const navigate = useNavigate();

  // keep the "live now" state fresh without a reload
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 30_000);
    return () => clearInterval(id);
  }, []);

  // Convert string dates to Date objects
  const sorted = events
    .map((e) => ({
      ...e,
      startTime: new Date(e.startTime),
      endTime: new Date(e.endTime),
    }))
    .sort((a, b) => a.startTime.getTime() - b.startTime.getTime());

  const typeLabel = (type: string) => {
    const key = `dash.type.${type}`;
    const label = t(key);
    return label === key ? type : label;
  };

  return (
    <section>
      <div className="dash-section-label">
        <Calendar size={16} />
        {t("dash.todaySchedule")}
        <button className="dash-add-btn" onClick={() => setOpen(true)}>
          <Plus size={14} />
          {t("dash.addEvent")}
        </button>
      </div>

      {sorted.length === 0 && <div className="timeline-empty">{t("dash.noEvents")}</div>}

      {sorted.map((e) => {
        const isLive = !e.done && e.startTime <= now && now < e.endTime;
        const isGroup = e.type === "groupSchedule";
        const isEnded = !e.done && e.endTime <= now;
        const isUpcoming = !e.done && !isLive && !isEnded;
        const dot = e.done ? "done" : isLive ? "now" : "later";

        return (
          <div key={e.id} className={`dash-event-card${isLive ? " live" : ""}${e.done ? " done" : ""}`}>
            <div className={`dash-status-dot ${dot}`} />

            <div className="dash-event-body">
              <div className="dash-event-title">{e.title}</div>
              <div className="dash-event-meta">
                <span>
                  <Clock size={14} />
                  {e.startTime.toLocaleTimeString([], timeFmt)}–{e.endTime.toLocaleTimeString([], timeFmt)}
                </span>
                <span>
                  {isGroup && <Users size={14} />}
                  {typeLabel(e.type)}
                </span>
              </div>
            </div>

            <div className="dash-event-actions">
              {e.done ? (
                <span className="dash-event-done-badge">
                  <Check size={14} />
                  {t("dash.done")}
                </span>
              ) : (
                isGroup && isUpcoming ? (
                  <button className="dash-btn-quiet" onClick={() => navigate(`/schedule/group/${e.groupId}`)}>
                    {t("dash.prepare")}
                  </button>
                ) : (
                  <button className={isLive ? "dash-btn-go" : "dash-btn-quiet"} onClick={() => onToggleDone(e.id)}>
                    {isGroup ? <Users size={16} /> : <Check size={16} />}
                    {isGroup ? t("dash.markAttendance") : t("dash.markDone")}
                  </button>
                )
              )}
              <div className="dash-row-tools">
              <button className="dash-icon-btn" onClick={() => setEditing(e)} title={t("dash.edit")} aria-label={t("dash.edit")}>
                <Pencil size={16} />
              </button>
              <button className="dash-icon-btn" onClick={() => onDelete(e.id)} title={t("dash.delete")} aria-label={t("dash.delete")}>
                <Trash2 size={16} />
              </button>
              </div>
            </div>
          </div>
        );
      })}

      {open && (
        <AddEventModal
          onClose={() => setOpen(false)}
          onAdd={(event) => {
            onAdd(event);
            setOpen(false);
          }}
        />
      )}

      {editing && (
        <AddEventModal
          event={editing}
          onClose={() => setEditing(null)}
          onAdd={() => {}}
          onUpdate={(event) => {
            onUpdate(event);

            setEditing(null);
          }}
        />
      )}
    </section>
  );
}
