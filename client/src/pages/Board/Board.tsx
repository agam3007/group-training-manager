import { Spinner } from "@/components/shared/Spinner";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { CalendarPlus, ChevronLeft, Clock, LayoutGrid, ChevronRight, Copy, FileText, Flag, SlidersHorizontal, X } from "lucide-react";
import type { BoardEvent, CalendarEvent, GoalEvent, Group, SessionOccurrence, StaffListItem, Training } from "@/shared/types";
import { getGroups } from "@/api/group";
import { createExtraSession, getSessionsRange, moveSession, removeAthletePlan, removeSessionException, removeSessionWorkout, saveLevelVariant, setAthletePlan, setSessionWorkout, updateExtraSession } from "@/api/sessions";
import type { AthletePlanBody } from "@/api/sessions";
import { getAthletes } from "@/api/athlete";
import { getGoals } from "@/api/goals";
import { createTraining, getTrainings, updateTraining } from "@/api/training";
import { getStaffList } from "@/api/staff";
import Library from "@/components/calendar/components/library/Library";
import TrainingPopup from "@/components/calendar/components/trainingPopup/TrainingPopup";
import AttendanceSession from "@/components/attendance/AttendanceSession";
import { useLang } from "@/i18n/LanguageContext";
import { ExtraDialog, SessionDialog } from "./BoardDialogs";
import { GoalDialog } from "@/components/goals/GoalDialog";
import ProgramBar, { type SkeletonSlot } from "./ProgramBar";
import PublishControl from "./PublishControl";
import WeekExportDialog from "./WeekExport";
import { CopyWeekDialog, WeekMeta } from "./WeekTools";
import EventDialog from "./EventDialog";
import DayCards from "./DayCards";
import { getEvents } from "@/api/weekTools";
import {
  DEFAULT_GROUP_COLOR,
  addDays,
  fmtTime,
  isoWeek,
  placeDay,
  sameDay,
  startOfWeek,
  toDateInput,
} from "./boardUtils";
import "./Board.css";

const ROW_H = 56; // px per hour
const SNAP_MIN = 15; // click / drop position snaps to 15 minutes
const DEFAULT_SESSION_MIN = 60; // length of a session created by a click or a library drop

const isLibraryDrag = (e: React.DragEvent) => e.dataTransfer.types.includes("trainingid");
const FROM_HOUR = 0; // the grid covers the whole day and scrolls
const TO_HOUR = 24;
const DEFAULT_SCROLL_HOUR = 15; // where the view opens when the week has no sessions

export default function Board() {
  const { t, dir } = useLang();
  const navigate = useNavigate();
  // deep links from the old calendar and the admin board: /board?group=<id>&athlete=<id>&week=<YYYY-MM-DD>
  const [params] = useSearchParams();
  const [weekStart, setWeekStart] = useState(() => {
    const w = /^(\d{4})-(\d{2})-(\d{2})$/.exec(params.get("week") ?? "");
    return startOfWeek(w ? new Date(Number(w[1]), Number(w[2]) - 1, Number(w[3])) : new Date());
  });
  const [groups, setGroups] = useState<Group[]>([]);
  const [groupId, setGroupId] = useState(params.get("group") ?? "");
  const [skeleton, setSkeleton] = useState<SkeletonSlot[]>([]); // empty slots of the season plan
  const [allSessions, setAllSessions] = useState<SessionOccurrence[]>([]);
  const [staffList, setStaffList] = useState<StaffListItem[]>([]);
  const [staffId, setStaffId] = useState("");
  const [sport, setSport] = useState("");
  const [athletes, setAthletes] = useState<{ id: string; name: string }[]>([]);
  const [athleteId, setAthleteId] = useState(params.get("athlete") ?? "");
  const [athleteText, setAthleteText] = useState("");
  useEffect(() => {
    // a linked athlete: show their name in the filter box once the list is loaded
    if (athleteId && !athleteText) setAthleteText(athletes.find((a) => a.id === athleteId)?.name ?? "");
  }, [athletes, athleteId, athleteText]);

  // filters apply on the client so every dropdown can be built from the loaded data
  const sessions = useMemo(
    () =>
      allSessions.filter(
        (s) =>
          (!groupId || s.groupId === groupId) &&
          (!sport || s.sport === sport) &&
          (!staffId || s.staff?.some((x) => x.id === staffId))
      ),
    [allSessions, groupId, sport, staffId]
  );
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);

  // races / tests / camps / goals (doc 18 §6)
  const [goals, setGoals] = useState<GoalEvent[]>([]);
  const [goalDlg, setGoalDlg] = useState<{ goal?: GoalEvent; date: string } | null>(null);

  // non-training events (biometric test, meeting...) and the copy-week dialog
  const [events, setEvents] = useState<BoardEvent[]>([]);
  const [eventDlg, setEventDlg] = useState<{ event?: BoardEvent; date: string } | null>(null);
  const [copyOpen, setCopyOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);

  // two looks of the same week: the time grid or day cards (the choice is remembered)
  const [view, setView] = useState<"grid" | "cards">(() => {
    try {
      return localStorage.getItem("bd_view") === "cards" ? "cards" : "grid";
    } catch {
      return "grid";
    }
  });
  const pickView = (v: "grid" | "cards") => {
    setView(v);
    try {
      localStorage.setItem("bd_view", v);
    } catch {
      /* storage unavailable: the choice just is not remembered */
    }
  };

  const [selected, setSelected] = useState<SessionOccurrence | null>(null);
  const [attendance, setAttendance] = useState<CalendarEvent | null>(null);
  const [adding, setAdding] = useState<{ start: Date; training?: Training } | null>(null);
  const [hint, setHint] = useState<{ di: number; top: number; height: number; label: string } | null>(null);
  const [toast, setToast] = useState<{ text: string; undo?: () => Promise<unknown> } | null>(null);
  const dragRef = useRef<{ occ: SessionOccurrence; grabY: number } | null>(null);

  // workout library (side panel) + workout editing
  // the library panel is open on wide screens by default; the choice is remembered
  const [libraryOpen, setLibraryOpen] = useState(() => {
    try {
      const saved = localStorage.getItem("bd_library");
      if (saved !== null) return saved === "1";
    } catch {
      /* storage unavailable: use the default */
    }
    return window.innerWidth >= 1000;
  });
  const toggleLibrary = () =>
    setLibraryOpen((open) => {
      try {
        localStorage.setItem("bd_library", open ? "0" : "1");
      } catch {
        /* remembering is optional */
      }
      return !open;
    });
  const [filterOpen, setFilterOpen] = useState(false);
  const filterRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!filterOpen) return;
    const onDown = (e: MouseEvent) => {
      if (filterRef.current && !filterRef.current.contains(e.target as Node)) setFilterOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [filterOpen]);
  const [trainings, setTrainings] = useState<Training[]>([]);
  const [libOver, setLibOver] = useState<string | null>(null);
  const [workoutFor, setWorkoutFor] = useState<{ occ: SessionOccurrence; training: Training } | null>(null);
  const [libraryEdit, setLibraryEdit] = useState<{ training: Training; isNew: boolean } | null>(null);

  const weekEnd = useMemo(() => addDays(weekStart, 7), [weekStart]);
  const days = useMemo(() => Array.from({ length: 7 }, (_, i) => addDays(weekStart, i)), [weekStart]);
  const today = new Date();

  useEffect(() => {
    getGroups()
      .then(setGroups)
      .catch(() => setFailed(true));
    getAthletes()
      .then((list: { id: string; name: string }[]) =>
        setAthletes(list.map((a) => ({ id: a.id, name: a.name })).sort((a, b) => a.name.localeCompare(b.name)))
      )
      .catch(() => {}); // athlete filter is optional
    getStaffList()
      .then((list) => setStaffList(list.filter((s) => s.active)))
      .catch(() => {}); // staff filter is optional: the board works without it
    getTrainings()
      .then(setTrainings)
      .catch(() => setFailed(true));
  }, []);

  const load = useCallback(async () => {
    try {
      setAllSessions(await getSessionsRange(weekStart, weekEnd, { athleteId: athleteId || undefined }));
      setFailed(false);
    } catch (err) {
      console.error("Failed to load sessions:", err);
      setFailed(true);
    } finally {
      setLoading(false);
    }
  }, [weekStart, weekEnd, athleteId]);

  const loadGoals = useCallback(async () => {
    try {
      setGoals(await getGoals(toDateInput(weekStart), toDateInput(addDays(weekStart, 6))));
    } catch {
      setGoals([]); // goals are optional: the board works without them
    }
  }, [weekStart]);
  useEffect(() => {
    loadGoals();
  }, [loadGoals]);

  const loadEvents = useCallback(async () => {
    try {
      setEvents(await getEvents(weekStart, addDays(weekStart, 7)));
    } catch {
      setEvents([]); // optional: the board works without events
    }
  }, [weekStart]);
  useEffect(() => {
    loadEvents();
  }, [loadEvents]);

  // events of the filtered group / athlete (all of them when no filter)
  const visibleEvents = useMemo(
    () => events.filter((e) => (!groupId || e.groupIds.includes(groupId)) && (!athleteId || e.athleteIds.includes(athleteId) || e.groupIds.length === 0)),
    [events, groupId, athleteId]
  );

  useEffect(() => {
    setLoading(true);
    load();
  }, [load]);

  const fromHour = FROM_HOUR;
  const hours = Array.from({ length: TO_HOUR - FROM_HOUR }, (_, i) => FROM_HOUR + i);

  // open the scrolling grid at the week's earliest session (once per week / group filter,
  // not after every edit, so the view does not jump while the coach works)
  const scrollRef = useRef<HTMLDivElement>(null);
  const scrolledKey = useRef("");
  useEffect(() => {
    if (loading) return;
    const key = `${weekStart.getTime()}|${groupId}`;
    if (scrolledKey.current === key) return;
    scrolledKey.current = key;
    const first = sessions.length
      ? Math.min(...sessions.map((s) => new Date(s.startTime).getHours() + new Date(s.startTime).getMinutes() / 60))
      : DEFAULT_SCROLL_HOUR;
    if (scrollRef.current) scrollRef.current.scrollTop = Math.max(0, (first - 0.5 - FROM_HOUR) * ROW_H);
  }, [loading, sessions, weekStart, groupId]);

  const byDay = useMemo(
    () =>
      days.map((d) =>
        placeDay(sessions.filter((s) => sameDay(new Date(s.startTime), d)))
      ),
    [days, sessions]
  );

  const openAttendance = (occ: SessionOccurrence) => {
    setSelected(null);
    setAttendance({
      id: occ.id,
      type: "groupSchedule",
      title: occ.groupName,
      startTime: new Date(occ.startTime),
      endTime: new Date(occ.endTime),
      groupId: occ.groupId,
      plannedTraining: occ.plannedTraining,
      createdAt: new Date(),
    });
  };

  // the group a new session / dropped workout belongs to: the group filter, else the only
  // group of the filtered person; "" = ambiguous (the dialog asks)
  const targetGroupId = useMemo(() => {
    if (groupId) return groupId;
    if (athleteId) return ""; // athlete view without a group: personal sessions (see `defaultTarget`)
    const person = staffList.find((s) => s.id === staffId);
    const ids = new Set((person?.assignments ?? []).filter((a) => !a.to).map((a) => a.groupId));
    return ids.size === 1 ? [...ids][0] : "";
  }, [groupId, athleteId, staffId, staffList]);
  // who a new session belongs to: the group, else the filtered athlete (personal session)
  const defaultTarget = targetGroupId ? `g:${targetGroupId}` : athleteId ? `a:${athleteId}` : "";
  const filteredAthlete = athletes.find((a) => a.id === athleteId);

  const sports = useMemo(() => [...new Set(groups.map((g) => g.sport).filter(Boolean))].sort(), [groups]);
  // active filters as removable chips next to the filter button
  const activeFilters = [
    groupId && { key: "g", label: groups.find((g) => g.id === groupId)?.name ?? groupId, clear: () => setGroupId("") },
    staffId && { key: "s", label: staffList.find((s) => s.id === staffId)?.name ?? staffId, clear: () => setStaffId("") },
    sport && { key: "p", label: sport, clear: () => setSport("") },
    athleteId && { key: "a", label: athletes.find((a) => a.id === athleteId)?.name ?? athleteId, clear: () => { setAthleteId(""); setAthleteText(""); } },
  ].filter(Boolean) as { key: string; label: string; clear: () => void }[];

  const blankTraining = (): Training => ({
    id: crypto.randomUUID(),
    title: "",
    description: "",
    type: "swim",
    equipment: [],
    steps: [],
    notes: "",
    creationDate: new Date(),
  });

  /** Put a COPY of the workout on one session (the library item is not linked). */
  const assignWorkout = async (occ: SessionOccurrence, training: Training) => {
    try {
      await setSessionWorkout(occ.id, training);
      setToast({ text: t("board.workoutAdded") });
      await load();
    } catch {
      setFailed(true);
    }
  };

  // ---- personal adaptations of group sessions ----
  const [planFor, setPlanFor] = useState<{ occ: SessionOccurrence; athleteId: string; note?: string; blank?: boolean } | null>(null);

  const savePlan = async (occ: SessionOccurrence, athlete: string, body: AthletePlanBody) => {
    try {
      if (athlete.startsWith("sg:")) {
        // a level's own workout (key `sg:<divisionId>:<subgroupId>`), not one athlete's
        const [, divisionId, subgroupId] = athlete.split(":");
        await saveLevelVariant(occ.id, divisionId, subgroupId, { mode: "replaced", training: body.training, note: body.note });
      } else {
        await setAthletePlan(occ.id, athlete, body);
      }
      await load();
    } catch {
      setFailed(true);
    }
  };
  const removePlan = async (occ: SessionOccurrence, athlete: string) => {
    try {
      await removeAthletePlan(occ.id, athlete);
      await load();
    } catch {
      setFailed(true);
    }
  };
  const writePlanWorkout = (occ: SessionOccurrence, athlete: string, note?: string) => {
    setSelected(null);
    setPlanFor({ occ, athleteId: athlete, note });
  };

  // keep an open session dialog in sync after its data is reloaded
  useEffect(() => {
    setSelected((prev) => (prev ? allSessions.find((s) => s.id === prev.id) ?? prev : prev));
  }, [allSessions]);

  const removeWorkout = async (occ: SessionOccurrence) => {
    try {
      await removeSessionWorkout(occ.id);
      setSelected(null);
      setToast({ text: t("board.workoutRemoved") });
      await load();
    } catch {
      setFailed(true);
    }
  };

  const editWorkout = (occ: SessionOccurrence) => {
    setSelected(null);
    setWorkoutFor({ occ, training: (occ.plannedTraining as Training | undefined) ?? blankTraining() });
  };

  const saveToLibrary = async (training: Training): Promise<Training> => {
    const created = await createTraining({ ...training, creationDate: undefined });
    setTrainings((prev) => [...prev, created]);
    return created;
  };

  const changed = () => {
    setSelected(null);
    setAdding(null);
    load();
  };

  // toast with "undo" disappears by itself
  useEffect(() => {
    if (!toast) return;
    const id = setTimeout(() => setToast(null), 8000);
    return () => clearTimeout(id);
  }, [toast]);

  /** Minutes-from-midnight for a pixel offset inside a day column, snapped. */
  const minutesAt = (px: number) => {
    const raw = fromHour * 60 + (px / ROW_H) * 60;
    return Math.max(0, Math.round(raw / SNAP_MIN) * SNAP_MIN);
  };
  const atMinutes = (day: Date, minutes: number) => {
    const d = new Date(day);
    d.setHours(0, minutes, 0, 0);
    return d;
  };

  // click on an empty spot of a day = new one-time session starting there
  const onColClick = (e: React.MouseEvent<HTMLDivElement>, day: Date) => {
    if (e.target !== e.currentTarget) return;
    const rect = e.currentTarget.getBoundingClientRect();
    setAdding({ start: atMinutes(day, minutesAt(e.clientY - rect.top)) });
  };

  // ---- drag a session to another day / time ----
  const dropTarget = (e: React.DragEvent<HTMLDivElement>, di: number) => {
    const drag = dragRef.current;
    if (!drag && !isLibraryDrag(e)) return null;
    const rect = e.currentTarget.getBoundingClientRect();
    const durMin = drag
      ? (new Date(drag.occ.endTime).getTime() - new Date(drag.occ.startTime).getTime()) / 60000
      : DEFAULT_SESSION_MIN;
    const minutes = Math.min(minutesAt(e.clientY - rect.top - (drag?.grabY ?? 0)), 24 * 60 - durMin);
    const start = atMinutes(days[di], minutes);
    return { start, end: new Date(start.getTime() + durMin * 60000), durMin, minutes };
  };

  const onDragOver = (e: React.DragEvent<HTMLDivElement>, di: number) => {
    if (!dragRef.current && !isLibraryDrag(e)) return;
    e.preventDefault();
    const target = dropTarget(e, di);
    if (!target) return;
    const top = (target.minutes / 60 - fromHour) * ROW_H;
    setHint((h) =>
      h && h.di === di && h.top === top
        ? h
        : { di, top, height: Math.max(26, (target.durMin / 60) * ROW_H - 2), label: `${fmtTime(target.start.toISOString())}–${fmtTime(target.end.toISOString())}` }
    );
  };

  /**
   * A library workout dropped where the group has no session = a one-time session
   * for the group we are writing for (the filtered group, or the filtered person's
   * only group). With no single group to pick, the dialog asks.
   */
  const dropLibraryWorkout = async (e: React.DragEvent, start: Date) => {
    let training: Training;
    try {
      training = JSON.parse(e.dataTransfer.getData("training")) as Training;
    } catch {
      setFailed(true);
      return;
    }
    if (!defaultTarget) {
      setAdding({ start, training });
      return;
    }
    const minutes = training.duration && training.duration > 0 ? training.duration : DEFAULT_SESSION_MIN;
    try {
      const created = await createExtraSession({
        ...(defaultTarget.startsWith("a:") ? { athleteId: defaultTarget.slice(2) } : { groupId: defaultTarget.slice(2) }),
        startTime: start,
        endTime: new Date(start.getTime() + minutes * 60000),
      });
      await setSessionWorkout(created.id, training);
      setToast({ text: t("board.createdWithWorkout") });
      await load();
    } catch {
      setFailed(true);
    }
  };

  const onDrop = async (e: React.DragEvent<HTMLDivElement>, di: number) => {
    e.preventDefault();
    const drag = dragRef.current;
    const target = dropTarget(e, di);
    dragRef.current = null;
    setHint(null);
    if (!target) return;
    if (!drag) {
      dropLibraryWorkout(e, target.start);
      return;
    }
    await performMove(drag.occ, target.start, target.end);
  };

  /** Move (or re-time) one session, with undo. Shared by the time grid and the day cards. */
  const performMove = async (occ: SessionOccurrence, start: Date, end: Date) => {
    const prevStart = new Date(occ.startTime);
    const prevEnd = new Date(occ.endTime);
    if (start.getTime() === prevStart.getTime()) return;
    try {
      if (occ.status === "extra") await updateExtraSession(occ.id, start, end);
      else await moveSession(occ.id, start, end);
      const undo = () =>
        (occ.status === "regular"
          ? removeSessionException(occ.id)
          : occ.status === "extra"
            ? updateExtraSession(occ.id, prevStart, prevEnd)
            : moveSession(occ.id, prevStart, prevEnd)
        ).then(load);
      setToast({ text: t("board.movedToast"), undo });
      load();
    } catch {
      setFailed(true);
    }
  };

  // ---- day cards: drag a card to another day (same time of day), drop a library workout on a day or on a card ----
  const cardDrag = {
    start: (occ: SessionOccurrence) => {
      dragRef.current = { occ, grabY: 0 };
    },
    end: () => {
      dragRef.current = null;
    },
    accepts: (e: React.DragEvent) => !!dragRef.current || isLibraryDrag(e),
    dropOnDay: async (e: React.DragEvent, day: Date) => {
      e.preventDefault();
      const drag = dragRef.current;
      dragRef.current = null;
      if (!drag) {
        if (isLibraryDrag(e)) await dropLibraryWorkout(e, atMinutes(day, 18 * 60));
        return;
      }
      const from = new Date(drag.occ.startTime);
      const start = new Date(day);
      start.setHours(from.getHours(), from.getMinutes(), 0, 0);
      await performMove(drag.occ, start, new Date(start.getTime() + (new Date(drag.occ.endTime).getTime() - from.getTime())));
    },
    dropOnSession: (e: React.DragEvent, occ: SessionOccurrence) => {
      if (occ.status === "cancelled" || occ.source || !isLibraryDrag(e)) return false;
      e.preventDefault();
      try {
        assignWorkout(occ, JSON.parse(e.dataTransfer.getData("training")) as Training);
      } catch {
        setFailed(true);
      }
      return true;
    },
  };

  const rangeLabel = `${weekStart.getDate()}.${weekStart.getMonth() + 1} – ${addDays(weekStart, 6).getDate()}.${addDays(weekStart, 6).getMonth() + 1}`;
  const empty = !loading && !failed && sessions.length === 0;

  // goals follow the group / athlete filter (an athlete also sees the goals of the groups they train in)
  const visibleGoals = useMemo(() => {
    const athleteGroups = new Set(allSessions.filter((s) => s.groupId).map((s) => s.groupId));
    return goals.filter((g) => {
      if (groupId) return g.ownerType === "group" && g.ownerId === groupId;
      if (athleteId) return g.ownerType === "athlete" ? g.ownerId === athleteId : athleteGroups.has(g.ownerId);
      return true;
    });
  }, [goals, groupId, athleteId, allSessions]);
  const goalsOn = (d: Date) => {
    const key = toDateInput(d);
    return visibleGoals.filter((g) => g.date <= key && (g.endDate ?? g.date) >= key);
  };

  return (
    <div className="bd-page">
      <div className="bd-title">
        <h1>{t("board.title")}</h1>
        <span className="bd-chip bd-chip-info">
          <bdi dir="ltr">{rangeLabel}</bdi> · {t("board.week")} {isoWeek(addDays(weekStart, 3))}
        </span>

        <button
          className="bd-btn bd-btn-icon"
          onClick={() => setGoalDlg({ date: toDateInput(sameDay(weekStart, startOfWeek(new Date())) ? new Date() : weekStart) })}
          aria-label={t("goal.add")}
          title={t("goal.add")}
        >
          <Flag size={16} />
        </button>

        <div className="bd-filter" ref={filterRef}>
          <button
            className={`bd-btn bd-btn-icon bd-filter-btn ${activeFilters.length ? "bd-btn-on" : ""}`}
            onClick={() => setFilterOpen((o) => !o)}
            aria-expanded={filterOpen}
            aria-label={t("board.filter")}
            title={t("board.filter")}
          >
            <SlidersHorizontal size={16} />
            {activeFilters.length > 0 && <span className="bd-badge">{activeFilters.length}</span>}
          </button>
          {filterOpen && (
            <div className="bd-popover">
              <label className="bd-field">
                <span>{t("board.group")}</span>
                <select value={groupId} onChange={(e) => setGroupId(e.target.value)}>
                  <option value="">{t("board.allGroups")}</option>
                  {groups.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="bd-field">
                <span>{t("board.staff")}</span>
                <select value={staffId} onChange={(e) => setStaffId(e.target.value)}>
                  <option value="">{t("board.allStaff")}</option>
                  {staffList.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} · {t(`st.role.${s.role}`)}
                    </option>
                  ))}
                </select>
              </label>
              <label className="bd-field">
                <span>{t("board.athlete")}</span>
                <input
                  list="bd-athletes"
                  value={athleteText}
                  placeholder={t("board.athletePlaceholder")}
                  onChange={(e) => {
                    setAthleteText(e.target.value);
                    const match = athletes.find((a) => a.name === e.target.value);
                    setAthleteId(match ? match.id : "");
                  }}
                />
                <datalist id="bd-athletes">
                  {athletes.map((a) => (
                    <option key={a.id} value={a.name} />
                  ))}
                </datalist>
              </label>
              {sports.length > 1 && (
                <label className="bd-field">
                  <span>{t("board.sport")}</span>
                  <select value={sport} onChange={(e) => setSport(e.target.value)}>
                    <option value="">{t("board.allSports")}</option>
                    {sports.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                </label>
              )}
            </div>
          )}
        </div>

        {activeFilters.map((f) => (
          <span key={f.key} className="bd-fchip">
            {f.label}
            <button onClick={f.clear} aria-label={t("board.clearFilters")}>
              <X size={12} />
            </button>
          </span>
        ))}

        <div className="bd-viewseg" role="group" aria-label={t("view.label")}>
          <button className={view === "grid" ? "on" : ""} onClick={() => pickView("grid")} title={t("view.grid")} aria-label={t("view.grid")}>
            <Clock size={15} />
          </button>
          <button className={view === "cards" ? "on" : ""} onClick={() => pickView("cards")} title={t("view.cards")} aria-label={t("view.cards")}>
            <LayoutGrid size={15} />
          </button>
        </div>
        {groupId && (
          <button className="bd-btn" onClick={() => setCopyOpen(true)}>
            <Copy size={14} /> {t("wt.copyTitle")}
          </button>
        )}
        <button className="bd-btn" onClick={() => setExportOpen(true)}>
          <FileText size={14} /> {t("wx.title")}
        </button>
        <button
          className="bd-btn bd-btn-icon"
          onClick={() => setEventDlg({ date: toDateInput(sameDay(weekStart, startOfWeek(new Date())) ? new Date() : weekStart) })}
          aria-label={t("ev.new")}
          title={t("ev.new")}
        >
          <CalendarPlus size={16} />
        </button>
        <PublishControl weekStart={weekStart} groupId={groupId} refreshKey={allSessions} />

        <div className="bd-weeknav">
          <button className="bd-btn bd-btn-icon" onClick={() => setWeekStart(addDays(weekStart, -7))} aria-label={t("board.prevWeek")}>
            <ChevronRight size={16} />
          </button>
          <button className="bd-btn" onClick={() => setWeekStart(startOfWeek(new Date()))}>
            {t("board.thisWeek")}
          </button>
          <button className="bd-btn bd-btn-icon" onClick={() => setWeekStart(addDays(weekStart, 7))} aria-label={t("board.nextWeek")}>
            <ChevronLeft size={16} />
          </button>
        </div>
      </div>
      <div className="bd-sub">{t("board.subtitle")}</div>
      {(groupId || athleteId) && (
        <ProgramBar owner={groupId ? { type: "group", id: groupId } : { type: "athlete", id: athleteId }} weekStart={weekStart} sessions={sessions} onSkeleton={setSkeleton} onSelectWeek={(monday) => { const m = monday.split("-").map(Number); setWeekStart(startOfWeek(new Date(m[0], m[1] - 1, m[2]))); }} />
      )}
      {groupId && groups.find((g) => g.id === groupId) && (
        <WeekMeta group={groups.find((g) => g.id === groupId)!} weekStart={weekStart} onEditSchedule={() => navigate(`/groups/${groupId}`)} />
      )}

      {failed && <div className="bd-banner bd-banner-bad">{t("board.loadFailed")}</div>}
      {empty && <div className="bd-banner bd-banner-info">{t("board.empty")}</div>}

      <div className="bd-body">
        <div className="bd-main">
      {view === "grid" ? (
      <div className="bd-grid-wrap" ref={scrollRef}>
        <div className="bd-grid" style={{ ["--bd-hours" as string]: hours.length, ["--bd-row" as string]: `${ROW_H}px` }}>
          <div className="bd-corner" />
          {days.map((d) => (
            <div key={d.toISOString()} className={`bd-dhead ${sameDay(d, today) ? "today" : ""}`}>
              <small>
                <bdi dir="ltr">
                  {d.getDate()}.{d.getMonth() + 1}
                </bdi>
                {sameDay(d, today) ? ` · ${t("board.today")}` : ""}
              </small>
              <b>{t(`day.full.${d.getDay()}`)}</b>
            </div>
          ))}

          {(visibleGoals.length > 0 || skeleton.length > 0 || visibleEvents.length > 0) && (
            <>
              <div className="bd-gcorner" />
              {days.map((d) => (
                <div key={d.toISOString()} className="bd-ghead">
                  {skeleton
                    .filter((k) => k.date === toDateInput(d))
                    .map((k) => (
                      <button key={k.id} className="bd-skel" onClick={() => navigate("/training-plans/calendar")} title={t("plan.skeletonHint")}>
                        <b>{[k.sport ? t(`lib.sport.${k.sport}`) : null, k.plannedMinutes ? `${k.plannedMinutes} ${t("plan.min")}` : null].filter(Boolean).join(" · ") || t("plan.skeleton")}</b>
                        <span>{k.focus || t("plan.skeleton")}</span>
                      </button>
                    ))}
                  {visibleEvents
                    .filter((e) => toDateInput(new Date(e.startTime)) === toDateInput(d))
                    .map((e) => (
                      <button key={e.id} className="bd-evchip" onClick={() => setEventDlg({ event: e, date: toDateInput(d) })} title={[e.title, e.note].filter(Boolean).join(" · ")}>
                        <bdi dir="ltr">{fmtTime(e.startTime)}</bdi>
                        <span>{e.title}</span>
                      </button>
                    ))}
                  {goalsOn(d).map((g) => (
                    <button
                      key={g.id}
                      className={`bd-goal bd-goal-${g.kind === "race" ? g.priority ?? "B" : g.kind}`}
                      onClick={() => setGoalDlg({ goal: g, date: g.date })}
                      title={[g.title, g.location, g.distance, g.target].filter(Boolean).join(" · ")}
                    >
                      <b>{g.kind === "race" ? g.priority ?? "B" : t(`goal.kind.${g.kind}`).slice(0, 1)}</b>
                      <span>{g.title}</span>
                    </button>
                  ))}
                </div>
              ))}
            </>
          )}

          <div className="bd-ruler">
            {hours.map((h) => (
              <span key={h} style={{ height: ROW_H }}>
                {String(h).padStart(2, "0")}:00
              </span>
            ))}
          </div>

          {days.map((d, di) => (
            <div
              key={d.toISOString()}
              className={`bd-col ${hint?.di === di ? "drop" : ""}`}
              style={{ height: hours.length * ROW_H }}
              onClick={(e) => onColClick(e, d)}
              onDragOver={(e) => onDragOver(e, di)}
              onDragLeave={(e) => {
                if (!e.currentTarget.contains(e.relatedTarget as Node)) setHint((h) => (h?.di === di ? null : h));
              }}
              onDrop={(e) => onDrop(e, di)}
            >
              {hours.map((h) => (
                <span key={h} className="bd-slotline" style={{ top: (h - fromHour) * ROW_H }} />
              ))}
              {hint?.di === di && (
                <div className="bd-ghost" style={{ top: hint.top, height: hint.height }}>
                  <bdi dir="ltr">{hint.label}</bdi>
                </div>
              )}
              {byDay[di].map(({ occ, lane, lanes }) => {
                const s = new Date(occ.startTime);
                const e = new Date(occ.endTime);
                const top = ((s.getHours() * 60 + s.getMinutes()) / 60 - fromHour) * ROW_H;
                const height = Math.max(26, ((e.getTime() - s.getTime()) / 3_600_000) * ROW_H - 2);
                const color = occ.groupColor || DEFAULT_GROUP_COLOR;
                return (
                  <div
                    key={occ.id}
                    role="button"
                    tabIndex={0}
                    draggable={occ.status !== "cancelled" && !occ.source}
                    onDragStart={(e) => {
                      dragRef.current = { occ, grabY: e.clientY - e.currentTarget.getBoundingClientRect().top };
                      e.dataTransfer.effectAllowed = "move";
                      e.dataTransfer.setData("text/plain", occ.id);
                    }}
                    onDragEnd={() => {
                      dragRef.current = null;
                      setHint(null);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") setSelected(occ);
                    }}
                    onDragOver={(e) => {
                      // a library workout dragged over a session
                      if (occ.status === "cancelled" || occ.source || !e.dataTransfer.types.includes("trainingid")) return;
                      e.preventDefault();
                      e.stopPropagation();
                      setLibOver(occ.id);
                    }}
                    onDragLeave={() => setLibOver((o) => (o === occ.id ? null : o))}
                    onDrop={(e) => {
                      if (occ.source || !e.dataTransfer.types.includes("trainingid")) return;
                      e.preventDefault();
                      e.stopPropagation();
                      setLibOver(null);
                      try {
                        const tr = JSON.parse(e.dataTransfer.getData("training")) as Training;
                        assignWorkout(occ, tr);
                      } catch {
                        setFailed(true);
                      }
                    }}
                    className={`bd-ev bd-ev-${occ.status} ${occ.personal ? "bd-ev-personal" : ""} ${occ.done ? "done" : ""} ${lanes >= 3 ? "bd-ev-tight" : ""} ${libOver === occ.id ? "lib-over" : ""}`}
                    style={{
                      top,
                      height,
                      insetInlineStart: `${(lane / lanes) * 100}%`,
                      width: `calc(${100 / lanes}% - 2px)`,
                      ["--bd-c" as string]: color,
                    }}
                    onClick={() => setSelected(occ)}
                    title={`${occ.groupName} ${fmtTime(occ.startTime)}–${fmtTime(occ.endTime)}`}
                  >
                    <span className="bd-ev-time">
                      <i className="bd-dot" />
                      <bdi dir="ltr">
                        {fmtTime(occ.startTime)}–{fmtTime(occ.endTime)}
                      </bdi>
                    </span>
                    <span className="bd-ev-name">{occ.title ? `${occ.groupName} — ${occ.title}` : occ.groupName}</span>
                    {!!occ.athleteFeedback?.length && (
                      <span className="bd-tag bd-tag-accent">{`RPE ${(occ.athleteFeedback.reduce((n, f) => n + f.rpe, 0) / occ.athleteFeedback.length).toFixed(1)} · ${occ.athleteFeedback.length}`}</span>
                    )}
                    {occ.report && (
                      <span className="bd-tag bd-tag-accent">{t(`board.exec.${occ.report.status}`)}</span>
                    )}
                    {occ.status === "moved" && <span className="bd-tag">{t("board.moved")}</span>}
                    {occ.status === "cancelled" && <span className="bd-tag">{t("board.cancelled")}</span>}
                    {occ.personal && <span className="bd-tag">{t("board.personalSession")}</span>}
                    {occ.status === "extra" && !occ.personal && <span className="bd-tag">{t("board.extra")}</span>}
                    {occ.myPlan?.mode === "adapted" && (
                      <span className="bd-tag bd-tag-accent">{`${t("board.adapted")} ${occ.myPlan.scale ?? 100}%`}</span>
                    )}
                    {occ.myPlan?.mode === "replaced" && <span className="bd-tag bd-tag-accent">{t("board.ownWorkout")}</span>}
                    {!athleteId && !!occ.adaptations?.length && (
                      <span className="bd-tag bd-tag-accent">{`${occ.adaptations.length} ${t("board.adaptationsShort")}`}</span>
                    )}
                    {occ.status !== "cancelled" &&
                      (occ.plannedTraining ? (
                        <span className="bd-ev-plan">
                          {(occ.myPlan?.mode === "replaced" ? occ.myPlan.training?.title : occ.plannedTraining.title) || t("board.untitled")}
                        </span>
                      ) : (
                        <span className="bd-ev-plan bd-ev-empty">{t("board.noPlan")}</span>
                      ))}
                    {!athleteId &&
                      occ.status !== "cancelled" &&
                      (occ.adaptations ?? []).slice(0, 2).map((a) => (
                        <span key={a.athleteId} className="bd-ev-plan bd-ev-adapt" title={a.note}>
                          {`${a.athleteName.split(" ")[0]}: ${
                            a.mode === "replaced" ? a.trainingTitle || t("board.ownWorkout") : `${t("board.adapted")} ${a.scale ?? 100}%`
                          }`}
                        </span>
                      ))}
                  </div>
                );
              })}
            </div>
          ))}
        </div>

        {loading && <div className="bd-overlay-msg"><Spinner inline size={18} label={t("common.loading")} /></div>}
      </div>
      ) : (
      <div className="bd-cards-wrap">
        <DayCards
          days={days}
          sessions={sessions}
          skeleton={skeleton}
          events={visibleEvents}
          goals={visibleGoals}
          showGroup={!groupId}
          athleteView={!!athleteId}
          onOpen={setSelected}
          onAddSession={(d) => setAdding({ start: atMinutes(d, 18 * 60) })}
          onAddEvent={(d) => setEventDlg({ date: toDateInput(d) })}
          onOpenEvent={(ev, d) => setEventDlg({ event: ev, date: toDateInput(d) })}
          onOpenGoal={(g) => setGoalDlg({ goal: g, date: g.date })}
          onOpenPlan={() => navigate("/training-plans/calendar")}
          drag={cardDrag}
        />
        {loading && <div className="bd-overlay-msg"><Spinner inline size={18} label={t("common.loading")} /></div>}
      </div>
      )}
        </div>
        <div className="bd-libdock">
          <button
            className="bd-libtab"
            onClick={toggleLibrary}
            aria-expanded={libraryOpen}
            aria-label={t("board.library")}
            title={t("board.library")}
          >
            {/* panel sits on the end side: open = arrow toward the edge (collapse), closed = back toward the grid */}
            {(dir === "rtl") === libraryOpen ? <ChevronLeft size={16} /> : <ChevronRight size={16} />}
          </button>
          {libraryOpen && (
          <aside className="bd-library">
            <Library
              trainings={trainings}
              onAdd={() => setLibraryEdit({ training: blankTraining(), isNew: true })}
              onSelect={(tr) => setLibraryEdit({ training: tr, isNew: false })}
              onUpdateTraining={async (tr) => {
                try {
                  await updateTraining(tr.id, tr);
                  setTrainings((prev) => prev.map((x) => (x.id === tr.id ? tr : x)));
                } catch {
                  setFailed(true);
                }
              }}
            />
          </aside>
          )}
        </div>
      </div>

      {selected && (
        <SessionDialog
          occ={selected}
          onClose={() => setSelected(null)}
          onChanged={changed}
          onOpenAttendance={openAttendance}
          onEditWorkout={editWorkout}
          onRemoveWorkout={removeWorkout}
          athletes={athletes}
          onSavePlan={savePlan}
          onRemovePlan={removePlan}
          onWritePlanWorkout={writePlanWorkout}
          group={groups.find((g) => g.id === selected.groupId)}
          onReload={load}
        />
      )}
      {toast && (
        <div className="bd-toast" role="status">
          <span>{toast.text}</span>
          {toast.undo && (
            <button
              onClick={() => {
                const undo = toast.undo!;
                setToast(null);
                undo().catch(() => setFailed(true));
              }}
            >
              {t("board.undo")}
            </button>
          )}
        </div>
      )}
      {adding && (
        <ExtraDialog
          groups={groups}
          athlete={filteredAthlete}
          defaultTarget={defaultTarget}
          defaultStart={adding.start}
          training={adding.training}
          onClose={() => setAdding(null)}
          onSaved={changed}
        />
      )}
      {eventDlg && (
        <EventDialog
          event={eventDlg.event}
          defaultDate={eventDlg.date}
          defaultGroupId={groupId}
          groups={groups}
          staff={staffList}
          onClose={() => setEventDlg(null)}
          onSaved={() => {
            setEventDlg(null);
            loadEvents();
          }}
        />
      )}
      {exportOpen && (
        <WeekExportDialog
          groupId={groupId}
          groupName={groups.find((g) => g.id === groupId)?.name ?? ""}
          weekStart={weekStart}
          sessions={sessions}
          onClose={() => setExportOpen(false)}
        />
      )}
      {copyOpen && groupId && groups.find((g) => g.id === groupId) && (
        <CopyWeekDialog
          group={groups.find((g) => g.id === groupId)!}
          groups={groups}
          weekStart={weekStart}
          onClose={() => setCopyOpen(false)}
          onDone={load}
        />
      )}
      {goalDlg && (
        <GoalDialog
          groups={groups}
          athletes={athletes}
          goal={goalDlg.goal}
          defaultDate={goalDlg.date}
          defaultOwner={groupId ? `g:${groupId}` : athleteId ? `a:${athleteId}` : ""}
          onClose={() => setGoalDlg(null)}
          onSaved={() => {
            setGoalDlg(null);
            loadGoals();
          }}
        />
      )}
      {planFor && !planFor.blank && (
        <div className="bd-overlay" onMouseDown={() => setPlanFor(null)}>
          <div className="bd-dialog bd-pick" onMouseDown={(e) => e.stopPropagation()}>
            <div className="bd-dlg-head">
              <div className="bd-dlg-title">{t("board.pickWorkoutFor")}</div>
              <button className="bd-icon-btn" onClick={() => setPlanFor(null)} aria-label={t("board.close")}>
                <X size={16} />
              </button>
            </div>
            <Library
              trainings={trainings}
              onAdd={() => setPlanFor({ ...planFor, blank: true })}
              onSelect={async (tr) => {
                const p = planFor;
                setPlanFor(null);
                await savePlan(p.occ, p.athleteId, { mode: "replaced", training: tr, note: p.note });
                setSelected(p.occ);
              }}
            />
          </div>
        </div>
      )}
      {planFor?.blank && (
        <TrainingPopup
          training={blankTraining()}
          mode="calendarSchedule"
          onSave={() => {}}
          onClose={() => setPlanFor(null)}
          onSaveOneTime={async (tr) => {
            const p = planFor;
            setPlanFor(null);
            await savePlan(p.occ, p.athleteId, { mode: "replaced", training: tr, note: p.note });
            setSelected(p.occ);
          }}
          onSaveLibrary={async (tr) => {
            const p = planFor;
            setPlanFor(null);
            try {
              await savePlan(p.occ, p.athleteId, { mode: "replaced", training: await saveToLibrary(tr), note: p.note });
              setSelected(p.occ);
            } catch {
              setFailed(true);
            }
          }}
        />
      )}
      {workoutFor && (
        <TrainingPopup
          training={workoutFor.training}
          mode="calendarSchedule"
          onSave={() => {}}
          onClose={() => setWorkoutFor(null)}
          onSaveOneTime={async (tr) => {
            const occ = workoutFor.occ;
            setWorkoutFor(null);
            await assignWorkout(occ, tr);
          }}
          onSaveLibrary={async (tr) => {
            const occ = workoutFor.occ;
            setWorkoutFor(null);
            try {
              await assignWorkout(occ, await saveToLibrary(tr));
            } catch {
              setFailed(true);
            }
          }}
          onDeleteTraining={
            workoutFor.occ.plannedTraining
              ? async () => {
                  const occ = workoutFor.occ;
                  setWorkoutFor(null);
                  await removeWorkout(occ);
                }
              : undefined
          }
        />
      )}
      {libraryEdit && (
        <TrainingPopup
          training={libraryEdit.training}
          mode={libraryEdit.isNew ? "libraryNew" : "libraryEdit"}
          onClose={() => setLibraryEdit(null)}
          onSave={async (tr) => {
            setLibraryEdit(null);
            try {
              await saveToLibrary(tr);
            } catch {
              setFailed(true);
            }
          }}
          onSaveAsNew={async (tr) => {
            setLibraryEdit(null);
            try {
              await saveToLibrary({ ...tr, id: crypto.randomUUID() });
            } catch {
              setFailed(true);
            }
          }}
          onUpdateExisting={async (tr) => {
            setLibraryEdit(null);
            try {
              await updateTraining(tr.id, tr);
              setTrainings((prev) => prev.map((x) => (x.id === tr.id ? tr : x)));
            } catch {
              setFailed(true);
            }
          }}
        />
      )}
      {attendance && (
        <AttendanceSession
          event={attendance}
          onClose={(saved) => {
            setAttendance(null);
            if (saved) load();
          }}
        />
      )}
    </div>
  );
}
