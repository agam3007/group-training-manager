import { Spinner } from "@/components/shared/Spinner";
import { useEffect, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { ArrowRight, Bandage, Check, Clock, Save, X } from "lucide-react";
import type { Athlete, AttendanceStatus, Facility, Group, SessionOccurrence } from "@/shared/types";
import type { CalendarEvent } from "@/shared/types/calendarEvent";
import { getDashboardToday } from "@/api/dashboard";
import { getAthleteGroupsByGroupId } from "@/api/athleteGroup";
import { getAthlete } from "@/api/athlete";
import { getGroup } from "@/api/group";
import { getSessionsRange } from "@/api/sessions";
import { facilitiesApi } from "@/api/orgSettings";
import { divisionsFor, laneLabel, lanesOf, subgroupOf } from "@/pages/Board/splitUtils";
import { getEventAttendance, recordBulkAttendance } from "@/api/attendance";
import { updateEvent } from "@/api/events";
import { createNote } from "@/api/notes";
import { useLang } from "@/i18n/LanguageContext";
import CameAnyway from "@/components/attendance/CameAnyway";
import { comesTo } from "@/components/groups/AttendDays/attendDays";
import "./Poolside.css";

// null = not marked yet. Only marked athletes are saved.
type Mark = AttendanceStatus | null;

const timeFmt: Intl.DateTimeFormatOptions = { hour: "2-digit", minute: "2-digit", hour12: false };
const LONG_PRESS_MS = 400;

export default function Poolside() {
  const { eventId } = useParams();
  const navigate = useNavigate();
  const { t } = useLang();

  const [event, setEvent] = useState<CalendarEvent | null>(null);
  const [athletes, setAthletes] = useState<Athlete[]>([]);
  // members not expected today (they come on other days): listed below, "came anyway" adds them
  const [others, setOthers] = useState<Athlete[]>([]);
  const [marks, setMarks] = useState<Record<string, Mark>>({});
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [saving, setSaving] = useState(false);
  // levels + lanes of this session (only when the group is split)
  const [occ, setOcc] = useState<SessionOccurrence | null>(null);
  const [group, setGroup] = useState<Group | null>(null);
  const [facility, setFacility] = useState<Facility | null>(null);
  const [noteFor, setNoteFor] = useState<Athlete | null>(null);
  const [noteText, setNoteText] = useState("");
  const pressTimer = useRef<ReturnType<typeof setTimeout>>(undefined);

  useEffect(() => {
    (async () => {
      try {
        const today = await getDashboardToday();
        const ev = today.events.find((e) => e.id === eventId);
        if (!ev) throw new Error("event not found");
        setEvent(ev);

        const links: { athleteId: string }[] = ev.groupId ? await getAthleteGroupsByGroupId(ev.groupId) : [];
        const loaded: Athlete[] = await Promise.all(links.map((l) => getAthlete(l.athleteId)));
        let g0: Group | null = null;
        let o0: SessionOccurrence | null = null;

        // levels and lanes are secondary: the attendance list works without them
        if (ev.groupId) {
          try {
            const [g, occs, facs] = await Promise.all([
              getGroup(ev.groupId),
              getSessionsRange(new Date(new Date(ev.startTime).getTime() - 3600_000), new Date(new Date(ev.endTime).getTime() + 3600_000), { groupId: ev.groupId }),
              facilitiesApi.all(),
            ]);
            const o = occs.find((x) => x.id === ev.id) ?? null;
            g0 = g;
            o0 = o;
            setGroup(g);
            setOcc(o);
            setFacility(facs.find((f) => f.id === (o?.split?.facilityId ?? g.facilityId)) ?? null);
          } catch (err) {
            console.error("Failed to load levels:", err);
          }
        }

        // Re-opening a saved session: show what was already recorded
        const existing = await getEventAttendance(ev.id);
        const prefill: Record<string, Mark> = {};
        for (const a of existing) prefill[a.athleteId] = a.status;
        setMarks(prefill);
        // only who is expected today (some come only on some days), and anyone already marked
        const expected = (a: Athlete) => !!prefill[a.id] || !g0 || comesTo(g0, o0?.split, a.id, { id: ev.id, startTime: new Date(ev.startTime).toISOString() });
        setAthletes(loaded.filter(expected));
        setOthers(loaded.filter((a) => !expected(a)));
      } catch (err) {
        console.error("Failed to load poolside view:", err);
        setFailed(true);
      } finally {
        setLoading(false);
      }
    })();
  }, [eventId]);

  if (loading) return <div className="ps-message"><Spinner label={t("poolside.loading")} /></div>;
  if (failed || !event) {
    return (
      <div className="ps-message ps-error">
        {t("poolside.loadFailed")}
        <button className="ps-btn-secondary" onClick={() => navigate("/")}>{t("poolside.back")}</button>
      </div>
    );
  }

  const start = new Date(event.startTime);
  const end = new Date(event.endTime);
  const now = new Date();
  const isLive = start <= now && now < end;

  const total = athletes.length;
  const marked = athletes.filter((a) => marks[a.id]).length;

  const setMark = (id: string, status: AttendanceStatus) =>
    setMarks((prev) => ({ ...prev, [id]: prev[id] === status ? null : status }));

  const markAll = (status: AttendanceStatus) =>
    setMarks(Object.fromEntries(athletes.map((a) => [a.id, status])));

  const startPress = (a: Athlete) => {
    pressTimer.current = setTimeout(() => setNoteFor(a), LONG_PRESS_MS);
  };
  const cancelPress = () => clearTimeout(pressTimer.current);

  const saveNote = async () => {
    if (!noteFor || !noteText.trim()) {
      setNoteFor(null);
      return;
    }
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
    setNoteFor(null);
    setNoteText("");
  };

  const save = async () => {
    setSaving(true);
    try {
      const records = athletes
        .filter((a) => marks[a.id])
        .map((a) => ({ athleteId: a.id, status: marks[a.id] as AttendanceStatus, isVerified: true }));
      await recordBulkAttendance(event.id, records);
      if (marked === total) await updateEvent(event.id, { ...event, done: true });
      navigate("/");
    } catch (err) {
      console.error("Failed to save attendance:", err);
      setSaving(false);
    }
  };

  // sections: one per level of the division that applies to this workout, then the athletes on the base workout
  const division = group ? divisionsFor(group.divisions, occ?.plannedTraining, occ?.sports)[0] : undefined;
  const sections: { key: string; title?: string; color?: string; coach?: string; lanes?: string; what?: string; people: Athlete[] }[] = division
    ? [
        ...division.subgroups.map((sub) => {
          const v = occ?.split?.variants.find((x) => x.divisionId === division.id && x.subgroupId === sub.id && !x.lane);
          return {
            key: sub.id,
            title: sub.name,
            color: sub.color,
            coach: sub.coachName,
            lanes: division.sports.includes("swim") ? laneLabel(lanesOf(sub, occ?.split)) : "",
            what: v?.mode === "scaled" ? `${v.scale ?? 100}%${v.note ? ` · ${v.note}` : ""}` : v?.mode === "replaced" ? `${v.training?.title ?? ""}${v.note ? ` · ${v.note}` : ""}` : v?.note,
            people: athletes.filter((a) => subgroupOf(division, occ?.split, a.id)?.id === sub.id),
          };
        }),
        { key: "base", title: t("dv.base"), people: athletes.filter((a) => !subgroupOf(division, occ?.split, a.id)) },
      ].filter((sec) => sec.people.length > 0)
    : [{ key: "all", people: athletes }];

  const initials = (name: string) => name.trim().split(/\s+/).map((p) => p[0]).join("").slice(0, 2);

  return (
    <div className="ps-frame">
      <div className="ps-header">
        <button className="ps-back" onClick={() => navigate("/")} aria-label={t("poolside.back")}>
          <ArrowRight size={20} />
        </button>
        <h1>{event.title}</h1>
        <div className="ps-meta">
          <span>
            <Clock size={16} />
            {start.toLocaleTimeString([], timeFmt)}–{end.toLocaleTimeString([], timeFmt)}
          </span>
          {facility && <span>{facility.name}</span>}
        </div>
        {isLive && (
          <div className="ps-live">
            <div className="ps-live-dot" />
            {t("poolside.live")}
          </div>
        )}
      </div>

      <div className="ps-quick">
        <button className="ps-all-here" onClick={() => markAll("ATTENDED")}>
          <Check size={16} /> {t("poolside.allHere")}
        </button>
        <button className="ps-all-out" onClick={() => markAll("MISSED")}>
          <X size={16} /> {t("poolside.allOut")}
        </button>
      </div>

      <div className="ps-list">
        {athletes.length === 0 && <div className="ps-empty">{t("poolside.noAthletes")}</div>}
        {sections.map((sec) => (
          <div key={sec.key}>
            {sec.title && (
              <div className="ps-level" style={{ borderInlineStartColor: sec.color ?? "#94a3b8" }}>
                <b>{sec.title}</b>
                {sec.coach && <span>{sec.coach}</span>}
                {sec.lanes && <span>{t("dv.lanes")} {sec.lanes}</span>}
                {sec.what && <span>{sec.what}</span>}
                <span>{sec.people.length}</span>
              </div>
            )}
            {sec.people.map((a) => {
          const mark = marks[a.id];
          const cls = mark === "ATTENDED" ? "here" : mark === "MISSED" ? "out" : "";
          return (
            <div
              key={a.id}
              className={`ps-row ${cls}`}
              onPointerDown={() => startPress(a)}
              onPointerUp={cancelPress}
              onPointerLeave={cancelPress}
              onContextMenu={(e) => {
                e.preventDefault();
                setNoteFor(a);
              }}
            >
              <div className="ps-avatar">{initials(a.name)}</div>
              <div className="ps-info">
                <div className="ps-name">{a.name}</div>
                {a.injured && (a.injuryType || a.injuryReturnDate) && (
                  <div className="ps-sub">
                    {[a.injuryType, a.injuryReturnDate && `${t("ap.injuryReturn")}: ${new Date(a.injuryReturnDate).toLocaleDateString()}`].filter(Boolean).join(" · ")}
                  </div>
                )}
              </div>
              {a.injured && (
                <span className="ps-flag">
                  <Bandage size={16} />
                  {t("poolside.injury")}
                </span>
              )}
              <div className="ps-actions">
                <button
                  className={`ps-act yes${mark === "ATTENDED" ? " active" : ""}`}
                  onClick={() => setMark(a.id, "ATTENDED")}
                  aria-label={t("poolside.here")}
                >
                  <Check size={24} />
                </button>
                <button
                  className={`ps-act no${mark === "MISSED" ? " active" : ""}`}
                  onClick={() => setMark(a.id, "MISSED")}
                  aria-label={t("poolside.out")}
                >
                  <X size={24} />
                </button>
              </div>
            </div>
          );
        })}
          </div>
        ))}
        <CameAnyway
          others={others}
          onAdd={(a) => {
            setOthers((o) => o.filter((x) => x.id !== a.id));
            setAthletes((list) => [...list, a]);
            setMarks((m) => ({ ...m, [a.id]: "ATTENDED" }));
          }}
        />
      </div>

      <div className="ps-bottom">
        <button className="ps-btn-primary" onClick={save} disabled={saving || marked === 0}>
          <Save size={20} />
          {t("poolside.save")} ({marked}/{total})
        </button>
      </div>

      {noteFor && (
        <div className="ps-popup-bg" onClick={() => setNoteFor(null)}>
          <div className="ps-sheet" onClick={(e) => e.stopPropagation()}>
            <h4>{t("poolside.quickNote")} — {noteFor.name}</h4>
            <div className="ps-hint">{t("poolside.noteHint")}</div>
            <textarea
              rows={2}
              value={noteText}
              onChange={(e) => setNoteText(e.target.value)}
              placeholder={t("poolside.notePlaceholder")}
              autoFocus
            />
            <div className="ps-sheet-actions">
              <button className="ps-cancel" onClick={() => { setNoteFor(null); setNoteText(""); }}>
                {t("poolside.cancel")}
              </button>
              <button className="ps-save" onClick={saveNote}>{t("poolside.save")}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
