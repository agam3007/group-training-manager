import { Spinner } from "@/components/shared/Spinner";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { CalendarPlus, ChevronLeft, Clock, LayoutGrid, ChevronRight, Rows3, Copy, FileText, Flag, History, MoreHorizontal, SlidersHorizontal, X } from "lucide-react";
import type { Athlete, BoardEvent, CalendarEvent, DeviceActivity, GoalEvent, Group, SessionOccurrence, StaffListItem, Training, WatchStatus, WatchSyncResult } from "@/shared/types";
import type { AthleteMembership } from "@/shared/types/membership";
import { getGroups } from "@/api/group";
import { duplicateSession, getSessionsRange, moveSession, removeAthletePlan, removeSessionException, setAthletePlan, updateExtraSession } from "@/api/sessions";
import type { AthletePlanBody } from "@/api/sessions";
import { getAthletes } from "@/api/athlete";
import { getAllAthleteGroups } from "@/api/athleteGroup";
import { getGoals } from "@/api/goals";
import { createTraining, getTrainings } from "@/api/training";
import { getStaffList } from "@/api/staff";
import Library from "@/components/calendar/components/library/Library";
import TrainingPopup from "@/components/calendar/components/trainingPopup/TrainingPopup";
import AttendanceSession from "@/components/attendance/AttendanceSession";
import { useLang } from "@/i18n/LanguageContext";
import { ExtraDialog, SessionDialog } from "./BoardDialogs";
import { GoalDialog } from "@/components/goals/GoalDialog";
import ProgramBar, { type SkeletonSlot } from "./ProgramBar";
import WeekLoad from "./WeekLoad";
import BlockActions, { type BlockChange } from "./BlockActions";
import PublishControl from "./PublishControl";
import WeekExportDialog from "./WeekExport";
import { CopyPreviousDialog, CopyWeekDialog, WeekMeta } from "./WeekTools";
import EventDialog from "./EventDialog";
import DayCards from "./DayCards";
import { FeedbackChip, FeedbackDialog, feedbackTone } from "./SessionFeedback";
import SportMark from "./SportMark";
import SidePanel, { type PanelMode } from "./SidePanel";
import WeeksView from "./WeeksView";
import { DeviceLine, UnplannedItem, WatchMark, WatchSection } from "./Watch";
import { TestChip, TestResultDialog } from "./TestResult";
import { adoptActivity, getUnplanned, getWatchStatus, ignoreActivity, syncWatch } from "@/api/watch";
import { ghostsOf, ghostText, GhostItem, isGhost, PostponedTag } from "./Postponed";
import { workoutLabel, type WorkoutPart } from "./workoutParts";
import { getEvents } from "@/api/weekTools";
import {
  DEFAULT_GROUP_COLOR,
  addDays,
  athletesRpe,
  canFeedback,
  fmtTime,
  isoWeek,
  emptyText,
  whenText,
  placeDay,
  sameDay,
  startOfWeek,
  toDateInput,
} from "./boardUtils";
import "./Board.css";

const ROW_H = 56; // px per hour
const SNAP_MIN = 15; // click / drop position snaps to 15 minutes
const DEFAULT_SESSION_MIN = 60; // length of a session created by a click or a library drop

const FROM_HOUR = 0; // the grid covers the whole day and scrolls
const TO_HOUR = 24;
const DEFAULT_SCROLL_HOUR = 15; // where the view opens when the week has no sessions

export default function Board() {
  const { t } = useLang();
  const navigate = useNavigate();
  // deep links from the old calendar and the admin board: /board?group=<id>&athlete=<id>&week=<YYYY-MM-DD>
  const [params] = useSearchParams();
  const [weekStart, setWeekStart] = useState(() => {
    const w = /^(\d{4})-(\d{2})-(\d{2})$/.exec(params.get("week") ?? "");
    return startOfWeek(w ? new Date(Number(w[1]), Number(w[2]) - 1, Number(w[3])) : new Date());
  });
  const [groups, setGroups] = useState<Group[]>([]);
  // group OR athlete (chosen in the side panel); an athlete link wins over a group one
  const [groupId, setGroupId] = useState(params.get("athlete") ? "" : params.get("group") ?? "");
  const [skeleton, setSkeleton] = useState<SkeletonSlot[]>([]); // empty slots of the season plan
  const [allSessions, setAllSessions] = useState<SessionOccurrence[]>([]);
  // missed this week and postponed to another week: only their placeholders are drawn here
  const [postponedAway, setPostponedAway] = useState<SessionOccurrence[]>([]);
  const [staffList, setStaffList] = useState<StaffListItem[]>([]);
  const [staffId, setStaffId] = useState("");
  const [sport, setSport] = useState("");
  const [athletes, setAthletes] = useState<Athlete[]>([]);
  const [memberships, setMemberships] = useState<AthleteMembership[]>([]);
  const [athleteId, setAthleteId] = useState(params.get("athlete") ?? "");
  const [panelMode, setPanelMode] = useState<PanelMode>(params.get("athlete") ? "ath" : "grp");
  const [panelOpen, setPanelOpen] = useState(() => localStorage.getItem("bd.panel") !== "closed");
  const openPanel = (open: boolean) => {
    setPanelOpen(open);
    localStorage.setItem("bd.panel", open ? "open" : "closed");
  };
  // the last group / athlete picked, so switching between the two modes comes back to them
  const lastPick = useRef({ group: groupId, athlete: athleteId });
  const pickGroup = (id: string) => {
    lastPick.current.group = id;
    setPanelMode("grp");
    setGroupId(id);
    setAthleteId("");
  };
  const pickAthlete = (id: string) => {
    lastPick.current.athlete = id;
    setPanelMode("ath");
    setAthleteId(id);
    setGroupId("");
  };
  const switchMode = (m: PanelMode) => {
    if (m === panelMode) return;
    if (m === "grp") pickGroup(lastPick.current.group);
    else {
      setPanelMode("ath");
      setGroupId("");
      setAthleteId(lastPick.current.athlete);
    }
  };

  // filters apply on the client so every dropdown can be built from the loaded data
  const shown = useCallback(
    (s: SessionOccurrence) => (!groupId || s.groupId === groupId) && (!sport || s.sport === sport) && (!staffId || !!s.staff?.some((x) => x.id === staffId)),
    [groupId, sport, staffId]
  );
  const sessions = useMemo(() => allSessions.filter(shown), [allSessions, shown]);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);

  // the 4 weeks before, for the load meter's ratio and last week's comparison (loaded once per week / athlete)
  const [prevAll, setPrevAll] = useState<SessionOccurrence[] | null>(null);
  const [planTarget, setPlanTarget] = useState<number | undefined>(undefined);
  const [planDeload, setPlanDeload] = useState<string[]>([]);
  useEffect(() => {
    let live = true;
    setPrevAll(null);
    getSessionsRange(addDays(weekStart, -28), weekStart, { athleteId: athleteId || undefined })
      .then((list) => live && setPrevAll(list.filter((s) => !s.postponedOut)))
      .catch(() => live && setPrevAll([]));
    return () => {
      live = false;
    };
  }, [weekStart, athleteId]);
  const history = useMemo(
    () =>
      prevAll &&
      prevAll.filter((s) => (!groupId || s.groupId === groupId) && (!sport || s.sport === sport) && (!staffId || s.staff?.some((x) => x.id === staffId))),
    [prevAll, groupId, sport, staffId]
  );
  const prevSessions = useMemo(() => history && history.filter((s) => new Date(s.startTime).getTime() >= addDays(weekStart, -7).getTime()), [history, weekStart]);

  // races / tests / camps / goals (doc 18 §6)
  const [goals, setGoals] = useState<GoalEvent[]>([]);
  const [goalDlg, setGoalDlg] = useState<{ goal?: GoalEvent; date: string } | null>(null);

  // non-training events (biometric test, meeting...) and the copy-week dialog
  const [events, setEvents] = useState<BoardEvent[]>([]);
  const [eventDlg, setEventDlg] = useState<{ event?: BoardEvent; date: string } | null>(null);
  const [copyOpen, setCopyOpen] = useState(false);
  const [copyPrevOpen, setCopyPrevOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);

  // three looks: the time grid or day cards of one week, or many weeks at once (the choice is remembered)
  type View = "grid" | "cards" | "weeks";
  const [view, setView] = useState<View>(() => {
    try {
      const v = localStorage.getItem("bd_view");
      return v === "cards" || v === "weeks" ? v : "grid";
    } catch {
      return "grid";
    }
  });
  // the one-week look to go back to from the weeks view
  const [weekView, setWeekView] = useState<"grid" | "cards">(() => (view === "weeks" ? "cards" : view));
  const pickView = (v: View) => {
    setView(v);
    if (v !== "weeks") setWeekView(v);
    try {
      localStorage.setItem("bd_view", v);
    } catch {
      /* storage unavailable: the choice just is not remembered */
    }
  };

  const [selected, setSelected] = useState<SessionOccurrence | null>(null);
  const [feedbackFor, setFeedbackFor] = useState<SessionOccurrence | null>(null);
  const [testFor, setTestFor] = useState<SessionOccurrence | null>(null);
  const [attendance, setAttendance] = useState<CalendarEvent | null>(null);
  const [adding, setAdding] = useState<{ start: Date; training?: Training; untimed?: boolean } | null>(null);
  const [hint, setHint] = useState<{ di: number; top: number; height: number; label: string } | null>(null);
  const [topDrop, setTopDrop] = useState<number | null>(null); // a session with no hour dragged over a day's top strip
  const [toast, setToast] = useState<{ text: string; undo?: () => Promise<unknown> } | null>(null);
  const dragRef = useRef<{ occ: SessionOccurrence; grabY: number } | null>(null);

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
  // week actions (copy week, export, event, goal) live in one "more" menu
  const [moreOpen, setMoreOpen] = useState(false);
  const moreRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!moreOpen) return;
    const onDown = (e: MouseEvent) => {
      if (moreRef.current && !moreRef.current.contains(e.target as Node)) setMoreOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [moreOpen]);
  // the full editor on one column of the session window; `save` puts the result back there
  /** `performed`: writing what was done in a past session (feedback "with changes"), not its plan */
  const [editorFor, setEditorFor] = useState<{ training: Training; save: (tr: Training) => Promise<void>; performed?: boolean } | null>(null);
  const openEditor = (training: Training, save: (tr: Training) => Promise<void>, as?: "performed") => setEditorFor({ training, save, performed: as === "performed" });

  const weekEnd = useMemo(() => addDays(weekStart, 7), [weekStart]);
  const days = useMemo(() => Array.from({ length: 7 }, (_, i) => addDays(weekStart, i)), [weekStart]);
  const today = new Date();

  useEffect(() => {
    getGroups()
      .then(setGroups)
      .catch(() => setFailed(true));
    getAthletes()
      .then((list: Athlete[]) => setAthletes([...list].sort((a, b) => a.name.localeCompare(b.name))))
      .catch(() => {}); // athlete filter is optional
    getAllAthleteGroups()
      .then((list: AthleteMembership[]) => setMemberships(Array.isArray(list) ? list : []))
      .catch(() => {}); // only the side panel's grouping uses it
    getStaffList()
      .then((list) => setStaffList(list.filter((s) => s.active)))
      .catch(() => {}); // staff filter is optional: the board works without it
    getTrainings()
      .then(setTrainings)
      .catch(() => setFailed(true));
  }, []);

  const load = useCallback(async () => {
    try {
      const list = await getSessionsRange(weekStart, weekEnd, { athleteId: athleteId || undefined, postponed: true });
      setAllSessions(list.filter((s) => !s.postponedOut));
      setPostponedAway(list.filter((s) => s.postponedOut));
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

  // ---- the athlete's watch (Watch.tsx): status, sync on opening the athlete, activities done but not planned ----
  const [watch, setWatch] = useState<WatchStatus | null>(null);
  const [watchSyncing, setWatchSyncing] = useState(false);
  const [lastSync, setLastSync] = useState<WatchSyncResult | undefined>(undefined);
  const [unplanned, setUnplanned] = useState<DeviceActivity[]>([]);
  const watchLink = athleteId && watch?.link?.athleteId === athleteId ? watch.link : undefined;
  const loadUnplanned = useCallback(async () => {
    if (!watchLink) return setUnplanned([]);
    try {
      setUnplanned(await getUnplanned(watchLink.athleteId, weekStart, weekEnd));
    } catch {
      setUnplanned([]); // optional: the board works without them
    }
  }, [watchLink, weekStart, weekEnd]);
  useEffect(() => {
    loadUnplanned();
  }, [loadUnplanned]);
  const runWatchSync = useCallback(
    async (id: string) => {
      setWatchSyncing(true);
      try {
        const r = await syncWatch(id);
        setLastSync(r);
        setWatch((w) => (w?.link?.athleteId === id ? { ...w, link: { ...w.link, pulledAt: r.at } } : w));
        await load();
        if (r.pulled || r.matched) {
          const list = await getUnplanned(id, weekStart, weekEnd).catch(() => null);
          if (list) setUnplanned(list);
        }
      } catch {
        setLastSync({ sent: 0, removed: 0, pulled: 0, matched: 0, unplanned: 0, at: new Date().toISOString(), errors: ["sync"] });
      } finally {
        setWatchSyncing(false);
      }
    },
    [load, weekStart, weekEnd]
  );
  // opening an athlete: their watch status, and a sync when linked (once per athlete while the board is open)
  const syncedFor = useRef(new Set<string>());
  useEffect(() => {
    setWatch(null);
    setLastSync(undefined);
    if (!athleteId) return;
    let live = true;
    getWatchStatus(athleteId)
      .then((st) => {
        if (!live) return;
        setWatch(st);
        if (st.link && !syncedFor.current.has(athleteId)) {
          syncedFor.current.add(athleteId);
          runWatchSync(athleteId);
        }
      })
      .catch(() => live && setWatch(null));
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runWatchSync changes with the week; the sync is per athlete
  }, [athleteId]);
  // a workout just written reaches the watch a few seconds after the save (the server sends it): look again once
  const watchRetry = useRef("");
  useEffect(() => {
    if (!watchLink?.autoSend) return;
    const now = Date.now();
    const missing = allSessions
      .filter((o) => !o.watch && o.status !== "cancelled" && new Date(o.startTime).getTime() > now && (o.myPlan?.training ?? o.myVariant?.training ?? o.plannedTraining)?.steps?.length)
      .map((o) => o.id)
      .sort()
      .join(",");
    if (!missing || missing === watchRetry.current) return;
    watchRetry.current = missing;
    const timer = setTimeout(load, 7000);
    return () => clearTimeout(timer);
  }, [allSessions, watchLink, load]);
  const adoptAct = async (a: DeviceActivity) => {
    try {
      await adoptActivity(a.id);
      setToast({ text: t("watch.adopted") });
      await Promise.all([load(), loadUnplanned()]);
    } catch {
      setFailed(true);
    }
  };
  const ignoreAct = async (a: DeviceActivity) => {
    setUnplanned((l) => l.filter((x) => x.id !== a.id));
    await ignoreActivity(a.id).catch(() => loadUnplanned());
  };
  const unplannedOn = (d: Date) => unplanned.filter((a) => {
    const [y, m, day] = a.startLocal.slice(0, 10).split("-").map(Number);
    return y === d.getFullYear() && m === d.getMonth() + 1 && day === d.getDate();
  });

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
    const timed = sessions.filter((s) => !s.timeOfDay); // a session with no hour sits in the top strip
    const first = timed.length
      ? Math.min(...timed.map((s) => new Date(s.startTime).getHours() + new Date(s.startTime).getMinutes() / 60))
      : DEFAULT_SCROLL_HOUR;
    if (scrollRef.current) scrollRef.current.scrollTop = Math.max(0, (first - 0.5 - FROM_HOUR) * ROW_H);
  }, [loading, sessions, weekStart, groupId]);

  // sessions with an hour sit on the time grid; personal ones with only a part of the day go in the strip on top
  // where a session was missed and then postponed: a faded placeholder that says where it went
  const ghosts = useMemo(() => ghostsOf([...sessions, ...postponedAway.filter(shown)], weekStart, weekEnd), [sessions, postponedAway, shown, weekStart, weekEnd]);
  const drawn = useMemo(() => [...sessions, ...ghosts], [sessions, ghosts]);
  const byDay = useMemo(
    () =>
      days.map((d) =>
        placeDay(drawn.filter((s) => !s.timeOfDay && sameDay(new Date(s.startTime), d)))
      ),
    [days, drawn]
  );
  const untimedByDay = useMemo(
    () => days.map((d) => drawn.filter((s) => s.timeOfDay && sameDay(new Date(s.startTime), d)).sort((a, b) => a.startTime.localeCompare(b.startTime))),
    [days, drawn]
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
  // feedback on a group session is about the filtered athlete when there is one
  const feedbackAthleteName = filteredAthlete?.name ?? "";
  const feedbackAthlete = useMemo(() => (athleteId ? { id: athleteId, name: feedbackAthleteName } : undefined), [athleteId, feedbackAthleteName]);

  const sports = useMemo(() => [...new Set(groups.map((g) => g.sport).filter(Boolean))].sort(), [groups]);
  // active filters as removable chips next to the filter button
  const activeFilters = [
    staffId && { key: "s", label: staffList.find((s) => s.id === staffId)?.name ?? staffId, clear: () => setStaffId("") },
    sport && { key: "p", label: sport, clear: () => setSport("") },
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

  const partLabel = (p: WorkoutPart) => p.name || t(`blk.kind.${p.kind}`);

  // ---- personal adaptations of group sessions ----
  const [planFor, setPlanFor] = useState<{ occ: SessionOccurrence; athleteId: string; note?: string; blank?: boolean } | null>(null);

  const savePlan = async (occ: SessionOccurrence, athlete: string, body: AthletePlanBody) => {
    try {
      await setAthletePlan(occ.id, athlete, body);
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
    if (!drag) return null;
    const rect = e.currentTarget.getBoundingClientRect();
    const durMin = drag
      ? (new Date(drag.occ.endTime).getTime() - new Date(drag.occ.startTime).getTime()) / 60000
      : DEFAULT_SESSION_MIN;
    const minutes = Math.min(minutesAt(e.clientY - rect.top - (drag?.grabY ?? 0)), 24 * 60 - durMin);
    const start = atMinutes(days[di], minutes);
    return { start, end: new Date(start.getTime() + durMin * 60000), durMin, minutes };
  };

  const onDragOver = (e: React.DragEvent<HTMLDivElement>, di: number) => {
    if (!dragRef.current) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = copyKey(e) ? "copy" : "move";
    const target = dropTarget(e, di);
    if (!target) return;
    const top = (target.minutes / 60 - fromHour) * ROW_H;
    setHint((h) =>
      h && h.di === di && h.top === top
        ? h
        : { di, top, height: Math.max(26, (target.durMin / 60) * ROW_H - 2), label: `${fmtTime(target.start.toISOString())}–${fmtTime(target.end.toISOString())}` }
    );
  };

  const onDrop = async (e: React.DragEvent<HTMLDivElement>, di: number) => {
    e.preventDefault();
    const drag = dragRef.current;
    const target = dropTarget(e, di);
    dragRef.current = null;
    setHint(null);
    if (!target) return;
    if (!drag) return;
    if (copyKey(e) && drag.occ.status !== "cancelled") await performCopy(drag.occ, target.start, target.end, true);
    else await performMove(drag.occ, target.start, target.end, true);
  };

  /** Move (or re-time) one session, with undo. Shared by the time grid and the day cards. */
  /** a block's ⧉ or a Ctrl-drag made copies: refresh and say so */
  const duplicated = (n: number) => {
    setToast({ text: t("dup.done").replace("{n}", String(n)) });
    load();
  };
  /** a block's delete / cancel / restore: say so (with undo for a cancel) and reload */
  const blockChanged: BlockChange = (text, undo) => {
    setToast({ text, undo: undo ? () => undo().then(load) : undefined });
    load();
  };
  /** Ctrl (or Alt) held while dropping a dragged session = a copy there instead of a move */
  const copyKey = (e: React.DragEvent) => e.ctrlKey || e.altKey || e.metaKey;
  const performCopy = async (occ: SessionOccurrence, start: Date, end: Date, toHour = false) => {
    try {
      await duplicateSession(occ.id, [{ startTime: start, endTime: end, timeOfDay: toHour ? undefined : occ.timeOfDay }]);
      duplicated(1);
    } catch {
      setFailed(true);
    }
  };

  /** `toHour`: dropped on an hour of the grid, so a session with only a part of the day gets that hour. */
  const performMove = async (occ: SessionOccurrence, start: Date, end: Date, toHour = false) => {
    const prevStart = new Date(occ.startTime);
    const prevEnd = new Date(occ.endTime);
    const timing = toHour && occ.timeOfDay ? null : undefined;
    if (start.getTime() === prevStart.getTime() && timing === undefined) return;
    try {
      if (occ.status === "extra") await updateExtraSession(occ.id, start, end, timing);
      else await moveSession(occ.id, start, end);
      const undo = () =>
        (occ.status === "regular"
          ? removeSessionException(occ.id)
          : occ.status === "extra"
            ? updateExtraSession(occ.id, prevStart, prevEnd, timing === null ? occ.timeOfDay : undefined)
            : moveSession(occ.id, prevStart, prevEnd)
        ).then(load);
      setToast({ text: t("board.movedToast"), undo });
      load();
    } catch {
      setFailed(true);
    }
  };

  // ---- day cards: drag a card to another day (same time of day) ----
  const cardDrag = {
    start: (occ: SessionOccurrence) => {
      dragRef.current = { occ, grabY: 0 };
    },
    end: () => {
      dragRef.current = null;
    },
    accepts: () => !!dragRef.current,
    dropOnDay: async (e: React.DragEvent, day: Date) => {
      e.preventDefault();
      const drag = dragRef.current;
      dragRef.current = null;
      if (!drag) return;
      const from = new Date(drag.occ.startTime);
      const start = new Date(day);
      start.setHours(from.getHours(), from.getMinutes(), 0, 0);
      const end = new Date(start.getTime() + (new Date(drag.occ.endTime).getTime() - from.getTime()));
      if (copyKey(e) && drag.occ.status !== "cancelled") await performCopy(drag.occ, start, end);
      else await performMove(drag.occ, start, end);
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
          <button className={view === "weeks" ? "on" : ""} onClick={() => pickView("weeks")} title={t("view.weeks")} aria-label={t("view.weeks")}>
            <Rows3 size={15} />
          </button>
        </div>
        <PublishControl weekStart={weekStart} groupId={groupId} refreshKey={allSessions} />
        <div className="bd-more" ref={moreRef}>
          <button className={`bd-btn bd-btn-icon ${moreOpen ? "bd-btn-on" : ""}`} onClick={() => setMoreOpen((o) => !o)} aria-expanded={moreOpen} aria-label={t("board.more")} title={t("board.more")}>
            <MoreHorizontal size={16} />
          </button>
          {moreOpen && (
            <div className="bd-menu" role="menu">
              <button role="menuitem" onClick={() => (setMoreOpen(false), setCopyPrevOpen(true))}>
                <History size={14} /> {t("wp.title")}
              </button>
              {groupId && (
                <button role="menuitem" onClick={() => (setMoreOpen(false), setCopyOpen(true))}>
                  <Copy size={14} /> {t("wt.copyTitle")}
                </button>
              )}
              <button role="menuitem" onClick={() => (setMoreOpen(false), setExportOpen(true))}>
                <FileText size={14} /> {t("wx.title")}
              </button>
              <button
                role="menuitem"
                onClick={() => (setMoreOpen(false), setEventDlg({ date: toDateInput(sameDay(weekStart, startOfWeek(new Date())) ? new Date() : weekStart) }))}
              >
                <CalendarPlus size={14} /> {t("ev.new")}
              </button>
              <button
                role="menuitem"
                onClick={() => (setMoreOpen(false), setGoalDlg({ date: toDateInput(sameDay(weekStart, startOfWeek(new Date())) ? new Date() : weekStart) }))}
              >
                <Flag size={14} /> {t("goal.add")}
              </button>
            </div>
          )}
        </div>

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
      {(groupId || athleteId) && (
        <ProgramBar owner={groupId ? { type: "group", id: groupId } : { type: "athlete", id: athleteId }} weekStart={weekStart} onSkeleton={setSkeleton} onTarget={setPlanTarget} onDeload={setPlanDeload} onSelectWeek={(monday) => { const m = monday.split("-").map(Number); setWeekStart(startOfWeek(new Date(m[0], m[1] - 1, m[2]))); }} />
      )}
      {groupId && groups.find((g) => g.id === groupId) && (
        <WeekMeta group={groups.find((g) => g.id === groupId)!} weekStart={weekStart} onEditSchedule={() => navigate(`/groups/${groupId}`)} />
      )}

      {!loading && <WeekLoad sessions={sessions} prevSessions={prevSessions} history={history} athlete={feedbackAthlete} days={days} target={groupId || athleteId ? planTarget : undefined} deloadSports={groupId || athleteId ? planDeload : undefined} athleteView={!!athleteId} />}

      {failed && <div className="bd-banner bd-banner-bad">{t("board.loadFailed")}</div>}
      {empty && view !== "weeks" && <div className="bd-banner bd-banner-info">{t("board.empty")}</div>}

      <div className="bd-body">
        <div className="bd-main">
      {view === "weeks" ? (
        <WeeksView
          key={weekStart.getTime()}
          weekStart={weekStart}
          athleteId={athleteId}
          athlete={feedbackAthlete}
          owner={groupId ? { type: "group", id: groupId } : athleteId ? { type: "athlete", id: athleteId } : undefined}
          shown={shown}
          groups={groups}
          groupChosen={!!groupId}
          refreshKey={allSessions}
          onOpen={setSelected}
          onGoWeek={(w) => {
            setWeekStart(w);
            pickView(weekView);
          }}
          onCopy={(occ, start, end) => performCopy(occ, start, end)}
        />
      ) : view === "grid" ? (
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

          {(visibleGoals.length > 0 || skeleton.length > 0 || visibleEvents.length > 0 || unplanned.length > 0 || untimedByDay.some((l) => l.length > 0)) && (
            <>
              <div className="bd-gcorner" />
              {days.map((d, di) => (
                <div
                  key={d.toISOString()}
                  className={`bd-ghead${topDrop === di ? " drop" : ""}`}
                  onDragOver={(e) => {
                    if (!dragRef.current?.occ.timeOfDay) return;
                    e.preventDefault();
                    setTopDrop(di);
                  }}
                  onDragLeave={(e) => {
                    if (!e.currentTarget.contains(e.relatedTarget as Node)) setTopDrop((x) => (x === di ? null : x));
                  }}
                  onDrop={(e) => {
                    setTopDrop(null);
                    if (dragRef.current?.occ.timeOfDay) cardDrag.dropOnDay(e, d);
                  }}
                >
                  {untimedByDay[di].map((occ) =>
                    isGhost(occ) ? (
                      <GhostItem key={occ.id} g={occ} onOpen={setSelected} className="bd-untimed" />
                    ) : (
                    <button
                      key={occ.id}
                      className={`bd-untimed bd-ev-${occ.status}${occ.done ? " done" : ""} ${feedbackTone(occ, feedbackAthlete)}`}
                      draggable={occ.status !== "cancelled"}
                      onDragStart={(e) => {
                        dragRef.current = { occ, grabY: 0 };
                        e.dataTransfer.effectAllowed = "copyMove";
                        e.dataTransfer.setData("text/plain", occ.id);
                      }}
                      onDragEnd={() => {
                        dragRef.current = null;
                        setHint(null);
                        setTopDrop(null);
                      }}
                      onClick={() => setSelected(occ)}
                      title={`${whenText(occ, t)} · ${occ.title || workoutLabel(occ.plannedTraining, partLabel) || occ.groupName}`}
                    >
                      <BlockActions occ={occ} onDuplicated={duplicated} onChange={blockChanged} />
                      <b>
                        <SportMark occ={occ} athleteView={!!athleteId} />
                        {whenText(occ, t)}
                        <WatchMark occ={occ} />
                      </b>
                      <span>{occ.title || (occ.plannedTraining ? workoutLabel(occ.plannedTraining, partLabel) || t("board.untitled") : emptyText(occ, t))}</span>
                      <DeviceLine occ={occ} athleteId={athleteId} />
                      <TestChip occ={occ} onOpen={setTestFor} />
                      <PostponedTag occ={occ} />
                      <FeedbackChip occ={occ} athlete={feedbackAthlete} onOpen={setFeedbackFor} />
                    </button>
                    )
                  )}
                  {unplannedOn(d).map((a) => (
                    <UnplannedItem key={a.id} act={a} onAdopt={adoptAct} onIgnore={ignoreAct} />
                  ))}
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
                if (isGhost(occ))
                  return (
                    <button
                      key={occ.id}
                      type="button"
                      className={`bd-ev bd-pp-ghost ${lanes >= 3 ? "bd-ev-tight" : height < 40 ? "bd-ev-short" : ""}`}
                      style={{ top, height, insetInlineStart: `${(lane / lanes) * 100}%`, width: `calc(${100 / lanes}% - 2px)`, ["--bd-c" as string]: color }}
                      onClick={(e) => {
                        e.stopPropagation();
                        setSelected(occ.ghostOf);
                      }}
                      title={t("pp.ghostHint")}
                    >
                      <span className="bd-ev-name bd-pp-ghost-name">{occ.title ? `${occ.groupName} — ${occ.title}` : occ.groupName}</span>
                      <span className="bd-pp-ghost-to">{ghostText(occ, t)}</span>
                    </button>
                  );
                return (
                  <div
                    key={occ.id}
                    role="button"
                    tabIndex={0}
                    draggable={occ.status !== "cancelled" && !occ.source}
                    onDragStart={(e) => {
                      dragRef.current = { occ, grabY: e.clientY - e.currentTarget.getBoundingClientRect().top };
                      e.dataTransfer.effectAllowed = "copyMove";
                      e.dataTransfer.setData("text/plain", occ.id);
                    }}
                    onDragEnd={() => {
                      dragRef.current = null;
                      setHint(null);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") setSelected(occ);
                    }}
                    className={`bd-ev bd-ev-${occ.status} ${occ.personal ? "bd-ev-personal" : ""} ${occ.done ? "done" : ""} ${lanes >= 3 ? "bd-ev-tight" : height < 40 ? "bd-ev-short" : ""} ${feedbackTone(occ, feedbackAthlete)}`}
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
                    <BlockActions occ={occ} onDuplicated={duplicated} onChange={blockChanged} />
                    <FeedbackChip occ={occ} athlete={feedbackAthlete} onOpen={setFeedbackFor} />
                    <span className="bd-ev-time">
                      <i className="bd-dot" />
                      <bdi dir="ltr">
                        {fmtTime(occ.startTime)}–{fmtTime(occ.endTime)}
                      </bdi>
                      <SportMark occ={occ} athleteView={!!athleteId} />
                      <WatchMark occ={occ} />
                    </span>
                    <span className="bd-ev-name">{occ.title ? `${occ.groupName} — ${occ.title}` : occ.groupName}</span>
                    {/* the feedback chip already says it, unless it is about the filtered athlete */}
                    {occ.report?.status && (athleteId || !canFeedback(occ)) && (
                      <span className="bd-tag bd-tag-accent">{t(`board.exec.${occ.report.status}`)}</span>
                    )}
                    {occ.postponedFrom ? <PostponedTag occ={occ} /> : occ.status === "moved" && <span className="bd-tag">{t("board.moved")}</span>}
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
                          {workoutLabel(occ.myPlan?.mode === "replaced" ? occ.myPlan.training : occ.plannedTraining, partLabel) || t("board.untitled")}
                        </span>
                      ) : (
                        <span className="bd-ev-plan bd-ev-empty">{emptyText(occ, t)}</span>
                      ))}
                    <DeviceLine occ={occ} athleteId={athleteId} />
                    <TestChip occ={occ} onOpen={setTestFor} />
                    {!athleteId && athletesRpe(occ) && (
                      <span className="bd-tag bd-tag-accent">{`${t("fb.athletesRpe")} ${athletesRpe(occ)!.avg} · ${athletesRpe(occ)!.count}`}</span>
                    )}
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
          ghosts={ghosts}
          skeleton={skeleton}
          events={visibleEvents}
          goals={visibleGoals}
          showGroup={!groupId}
          athleteView={!!athleteId}
          onOpen={setSelected}
          onDuplicated={duplicated}
          onBlockChange={blockChanged}
          onAddSession={(d) => setAdding({ start: atMinutes(d, 18 * 60), untimed: true })}
          onAddEvent={(d) => setEventDlg({ date: toDateInput(d) })}
          onOpenEvent={(ev, d) => setEventDlg({ event: ev, date: toDateInput(d) })}
          onOpenGoal={(g) => setGoalDlg({ goal: g, date: g.date })}
          onOpenPlan={() => navigate("/training-plans/calendar")}
          drag={cardDrag}
          feedbackAthlete={feedbackAthlete}
          onFeedback={setFeedbackFor}
          onTest={setTestFor}
          groups={groups}
          unplanned={unplanned}
          onAdoptActivity={adoptAct}
          onIgnoreActivity={ignoreAct}
        />
        {loading && <div className="bd-overlay-msg"><Spinner inline size={18} label={t("common.loading")} /></div>}
      </div>
      )}
        </div>
        <SidePanel
          mode={panelMode}
          onMode={switchMode}
          groups={groups}
          athletes={athletes}
          memberships={memberships}
          groupId={groupId}
          athleteId={athleteId}
          onPickGroup={pickGroup}
          onPickAthlete={pickAthlete}
          weekStart={weekStart}
          refreshKey={allSessions}
          open={panelOpen}
          onOpen={openPanel}
          view={view === "cards" ? "cards" : "grid"}
          watchSlot={
            athleteId && watch ? (
              <WatchSection
                key={`watch-${athleteId}`}
                athleteId={athleteId}
                status={watch}
                syncing={watchSyncing}
                lastSync={lastSync}
                weekSessions={sessions.filter((o) => new Date(o.startTime).getTime() > Date.now() && o.status !== "cancelled")}
                onStatus={setWatch}
                onSync={() => runWatchSync(athleteId)}
                onChanged={() => {
                  load();
                  loadUnplanned();
                }}
              />
            ) : null
          }
        />
      </div>

      {selected && (
        <SessionDialog
          occ={selected}
          onClose={() => setSelected(null)}
          onChanged={changed}
          onOpenAttendance={openAttendance}
          onOpenEditor={openEditor}
          trainings={trainings}
          athletes={athletes}
          onSavePlan={savePlan}
          onRemovePlan={removePlan}
          onWritePlanWorkout={writePlanWorkout}
          group={groups.find((g) => g.id === selected.groupId)}
          onReload={load}
          onGroupChanged={() => getGroups().then(setGroups).catch(() => setFailed(true))}
          sessions={sessions}
          feedbackAthlete={feedbackAthlete}
          watchLink={watchLink}
        />
      )}
      {testFor && (
        <TestResultDialog occ={testFor} athleteId={athleteId || (testFor.personal ? testFor.athleteId : undefined)} onClose={() => setTestFor(null)} onSaved={load} />
      )}
      {feedbackFor && (
        <FeedbackDialog
          occ={feedbackFor}
          athlete={feedbackAthlete}
          onClose={() => setFeedbackFor(null)}
          onOpenEditor={openEditor}
          onSaved={(stay) => {
            if (!stay) setFeedbackFor(null);
            load();
          }}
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
          untimed={adding.untimed}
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
          groups={groups}
          athletes={athletes}
          onClose={() => setExportOpen(false)}
        />
      )}
      {copyPrevOpen && (
        <CopyPreviousDialog
          owner={
            groupId
              ? { groupId, name: groups.find((g) => g.id === groupId)?.name ?? "" }
              : athleteId
                ? { athleteId, name: athletes.find((a) => a.id === athleteId)?.name ?? "" }
                : { name: t("wp.allGroups") }
          }
          weekStart={weekStart}
          onClose={() => setCopyPrevOpen(false)}
          onDone={(r) => {
            setCopyPrevOpen(false);
            setToast({ text: t("wp.done").replace("{n}", String(r.written + (r.created ?? 0))) });
            load();
          }}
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
      {editorFor && (
        <TrainingPopup
          training={editorFor.training}
          mode={editorFor.performed ? "performed" : "calendarSchedule"}
          banner={editorFor.performed ? t("fb.doneBanner") : undefined}
          onSave={() => {}}
          onClose={() => setEditorFor(null)}
          onSaveOneTime={async (tr) => {
            const { save } = editorFor;
            setEditorFor(null);
            await save(tr);
          }}
          onSaveLibrary={async (tr) => {
            const { save } = editorFor;
            setEditorFor(null);
            try {
              await save(await saveToLibrary(tr));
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
