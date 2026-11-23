import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { AlertTriangle, ChevronLeft, ChevronRight, CloudOff, X } from "lucide-react";
import type { Branch, GoalEvent, Group, ProgramWeekContext, SessionOccurrence, WeekPublicationStatus } from "@/shared/types";
import { getGroups } from "@/api/group";
import { getSessionsRange, bulkCancelSessions } from "@/api/sessions";
import { getGoals } from "@/api/goals";
import { getProgramContext } from "@/api/program";
import { getWeekStatuses } from "@/api/publications";
import { branchesApi } from "@/api/orgSettings";
import { useLang } from "@/i18n/LanguageContext";
import PublishControl from "../Board/PublishControl";
import { DEFAULT_GROUP_COLOR, addDays, fmtTime, sameDay, startOfWeek, toDateInput } from "../Board/boardUtils";
import { deviates, plannedHours, sessionHours, sessionIssues, type Issue } from "./health";
import "../Board/Board.css";
import "./AdminBoard.css";

type By = "group" | "staff";
type Row = { key: string; label: string; color?: string; sessions: SessionOccurrence[]; groupId?: string };
const ISSUES: Issue[] = ["noContent", "noStaff", "conflict"];
const NO_STAFF = "__none__";

/**
 * Admin board (doc 18 step 7): every group and instructor of the week in one view, with a health layer
 * (sessions without a workout, without an instructor, an instructor in two places, weeks off the plan's target,
 * groups not published), instructor hours, and a bulk cancel (holiday / closed facility / weather).
 * It is a view, not a planning tool: clicking a session opens the weekly board on that group and week.
 */
export default function AdminBoard() {
  const { t } = useLang();
  const navigate = useNavigate();
  const [weekStart, setWeekStart] = useState(() => startOfWeek(new Date()));
  const [by, setBy] = useState<By>("group");
  const [sport, setSport] = useState("");
  const [branchId, setBranchId] = useState("");
  const [branches, setBranches] = useState<Branch[]>([]);
  const [showGoals, setShowGoals] = useState(true);
  const [showHealth, setShowHealth] = useState(true);
  const [only, setOnly] = useState<Issue | "">("");
  const [groups, setGroups] = useState<Group[]>([]);
  const [sessions, setSessions] = useState<SessionOccurrence[]>([]);
  const [goals, setGoals] = useState<GoalEvent[]>([]);
  const [pubs, setPubs] = useState<WeekPublicationStatus[]>([]);
  const [plans, setPlans] = useState<Record<string, ProgramWeekContext | undefined>>({});
  const [failed, setFailed] = useState(false);
  const [loading, setLoading] = useState(true);
  const [bulk, setBulk] = useState(false);

  const week = toDateInput(weekStart);
  const days = useMemo(() => Array.from({ length: 7 }, (_, i) => addDays(weekStart, i)), [weekStart]);
  const now = useMemo(() => new Date(), [sessions]); // eslint-disable-line react-hooks/exhaustive-deps

  const load = useCallback(async () => {
    setLoading(true);
    setFailed(false);
    try {
      const end = addDays(weekStart, 7);
      const [g, s, goalList, p] = await Promise.all([
        getGroups(),
        getSessionsRange(weekStart, end),
        getGoals(week, toDateInput(addDays(weekStart, 6))),
        getWeekStatuses(week).catch(() => [] as WeekPublicationStatus[]),
      ]);
      setGroups(g);
      setSessions(s.filter((o) => !o.personal && !!o.groupId));
      setGoals(goalList);
      setPubs(p);
      // what the season plan says about each group this week (optional)
      const mid = toDateInput(addDays(weekStart, 3));
      const entries = await Promise.all(
        g.map(async (grp: Group) => [grp.id, (await getProgramContext("group", grp.id, mid).catch(() => []))[0]] as const)
      );
      setPlans(Object.fromEntries(entries));
    } catch {
      setFailed(true);
    } finally {
      setLoading(false);
    }
  }, [weekStart, week]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    branchesApi.all().then(setBranches).catch(() => setBranches([]));
  }, []);

  const sports = useMemo(() => [...new Set(groups.map((g) => g.sport).filter(Boolean))], [groups]);
  const issues = useMemo(() => sessionIssues(sessions, now), [sessions, now]);
  const pubOf = useMemo(() => new Map(pubs.map((p) => [p.groupId, p])), [pubs]);
  const inBranch = useMemo(() => new Set(groups.filter((g) => !branchId || g.branchId === branchId).map((g) => g.id)), [groups, branchId]);
  const visible = useMemo(() => sessions.filter((s) => (!sport || s.sport === sport) && inBranch.has(s.groupId)), [sessions, sport, inBranch]);

  // ---- rows: by group, or by instructor (a session with several instructors shows in each row) ----
  const rows: Row[] = useMemo(() => {
    if (by === "group") {
      return groups
        .filter((g) => (!sport || g.sport === sport) && inBranch.has(g.id))
        .map((g) => ({ key: g.id, label: g.name, color: g.color, groupId: g.id, sessions: visible.filter((s) => s.groupId === g.id) }));
    }
    const map = new Map<string, Row>();
    for (const s of visible) {
      const owners = s.staff?.length ? s.staff : [{ id: NO_STAFF, name: t("ab.noStaffRow"), role: "" }];
      for (const o of owners) {
        const row = map.get(o.id) ?? { key: o.id, label: o.name, sessions: [] };
        row.sessions.push(s);
        map.set(o.id, row);
      }
    }
    return [...map.values()].sort((a, b) => (a.key === NO_STAFF ? 1 : b.key === NO_STAFF ? -1 : a.label.localeCompare(b.label)));
  }, [by, groups, visible, sport, inBranch, t]);

  const shown = only ? rows.map((r) => ({ ...r, sessions: r.sessions.filter((s) => issues.get(s.id)?.includes(only)) })).filter((r) => r.sessions.length) : rows;

  // ---- counts for the summary ----
  const counts = useMemo(() => {
    const c: Record<Issue, number> = { noContent: 0, noStaff: 0, conflict: 0 };
    for (const s of visible) for (const i of issues.get(s.id) ?? []) c[i]++;
    return c;
  }, [visible, issues]);
  const offPlan = groups.filter((g) => deviates(plannedHours(visible.filter((s) => s.groupId === g.id)), plans[g.id]?.targetVolumeHours)).length;
  const unpublished = pubs.filter((p) => p.sessions > 0 && p.state !== "published").length;

  // ---- instructor hours of the week ----
  const hours = useMemo(() => {
    const m = new Map<string, { name: string; hours: number; sessions: number }>();
    for (const s of visible) {
      if (s.status === "cancelled") continue;
      for (const o of s.staff ?? []) {
        const cur = m.get(o.id) ?? { name: o.name, hours: 0, sessions: 0 };
        cur.hours += sessionHours(s);
        cur.sessions++;
        m.set(o.id, cur);
      }
    }
    return [...m.values()].sort((a, b) => b.hours - a.hours);
  }, [visible]);

  const open = (s: SessionOccurrence) => navigate(`/board?group=${encodeURIComponent(s.groupId)}&week=${week}`);
  const issueText = (id: string) => (issues.get(id) ?? []).map((i) => t(`ab.issue.${i}`)).join(" · ");

  return (
    <div className="bd-page ab">
      <div className="bd-title">
        <h1>{t("ab.title")}</h1>
        <PublishControl weekStart={weekStart} groupId="" refreshKey={sessions} />
        <div className="bd-weeknav">
          <button className="bd-btn" onClick={() => setBulk(true)}>
            <CloudOff size={14} /> {t("ab.bulk")}
          </button>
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

      <div className="ab-bar">
        <div className="ab-seg" role="group" aria-label={t("ab.by")}>
          <button className={by === "group" ? "on" : ""} onClick={() => setBy("group")}>
            {t("ab.byGroup")}
          </button>
          <button className={by === "staff" ? "on" : ""} onClick={() => setBy("staff")}>
            {t("ab.byStaff")}
          </button>
        </div>
        {branches.length > 0 && (
          <select className="ab-select" value={branchId} onChange={(e) => setBranchId(e.target.value)} aria-label={t("st.tab.branches")}>
            <option value="">{t("ab.allBranches")}</option>
            {branches.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </select>
        )}
        {sports.length > 1 && (
          <select className="ab-select" value={sport} onChange={(e) => setSport(e.target.value)} aria-label={t("board.sport")}>
            <option value="">{t("board.allSports")}</option>
            {sports.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        )}
        <label className="ab-check">
          <input type="checkbox" checked={showGoals} onChange={(e) => setShowGoals(e.target.checked)} /> {t("ab.layerGoals")}
        </label>
        <label className="ab-check">
          <input type="checkbox" checked={showHealth} onChange={(e) => setShowHealth(e.target.checked)} /> {t("ab.layerHealth")}
        </label>
      </div>

      {showHealth && (
        <div className="ab-health">
          {ISSUES.map((i) => (
            <button key={i} className={`ab-hchip ${counts[i] ? "bad" : ""} ${only === i ? "on" : ""}`} disabled={!counts[i]} onClick={() => setOnly(only === i ? "" : i)}>
              <AlertTriangle size={12} /> {t(`ab.issue.${i}`)} · {counts[i]}
            </button>
          ))}
          <span className={`ab-hchip static ${offPlan ? "bad" : ""}`}>
            {t("ab.offPlan")} · {offPlan}
          </span>
          <span className={`ab-hchip static ${unpublished ? "bad" : ""}`}>
            {t("ab.unpublished")} · {unpublished}
          </span>
        </div>
      )}

      {failed && <div className="bd-banner bd-banner-bad">{t("board.loadFailed")}</div>}
      {!failed && !loading && shown.length === 0 && <div className="bd-banner bd-banner-info">{t("ab.empty")}</div>}

      <div className="ab-grid-wrap">
        <div className="ab-grid">
          <div className="ab-corner" />
          {days.map((d) => (
            <div key={d.toISOString()} className={`ab-dhead ${sameDay(d, new Date()) ? "today" : ""}`}>
              <small>
                <bdi dir="ltr">
                  {d.getDate()}.{d.getMonth() + 1}
                </bdi>
              </small>
              <b>{t(`day.full.${d.getDay()}`)}</b>
            </div>
          ))}

          {shown.map((row) => {
            const plan = row.groupId ? plans[row.groupId] : undefined;
            const planned = plannedHours(row.sessions);
            const off = deviates(planned, plan?.targetVolumeHours);
            const pub = row.groupId ? pubOf.get(row.groupId) : undefined;
            return (
              <div className="ab-row" key={row.key}>
                <div className="ab-rhead" style={{ ["--ab-c" as string]: row.color || DEFAULT_GROUP_COLOR }}>
                  <b>{row.label}</b>
                  {plan && (
                    <small className={showHealth && off ? "warn" : ""}>
                      {t("plan.week")} {plan.weekNumber} · {plan.phase} · {Math.round(planned * 10) / 10}/{plan.targetVolumeHours ?? "-"} {t("plan.h")}
                    </small>
                  )}
                  {pub && pub.sessions > 0 && <span className={`bd-pub bd-pub-${pub.state}`}>{t(`pub.${pub.state}`)}</span>}
                </div>
                {days.map((d) => {
                  const key = toDateInput(d);
                  const cell = row.sessions.filter((s) => toDateInput(new Date(s.startTime)) === key).sort((a, b) => a.startTime.localeCompare(b.startTime));
                  const dayGoals =
                    showGoals && by === "group" && row.groupId
                      ? goals.filter((g) => g.ownerType === "group" && g.ownerId === row.groupId && g.date <= key && (g.endDate ?? g.date) >= key)
                      : [];
                  return (
                    <div className="ab-cell" key={key}>
                      {dayGoals.map((g) => (
                        <span key={g.id} className={`bd-goal bd-goal-${g.kind === "race" ? g.priority ?? "B" : g.kind}`} title={g.title}>
                          <b>{g.kind === "race" ? g.priority ?? "B" : t(`goal.kind.${g.kind}`).slice(0, 1)}</b>
                          <span>{g.title}</span>
                        </span>
                      ))}
                      {cell.map((s) => {
                        const flagged = showHealth && (issues.get(s.id)?.length ?? 0) > 0;
                        return (
                          <button
                            key={s.id + row.key}
                            className={`ab-ev ${s.status === "cancelled" ? "cancelled" : ""} ${flagged ? "flag" : ""}`}
                            style={{ ["--ab-c" as string]: s.groupColor || DEFAULT_GROUP_COLOR }}
                            onClick={() => open(s)}
                            title={[s.groupName, (s.staff ?? []).map((x) => x.name).join(", "), flagged ? issueText(s.id) : ""].filter(Boolean).join(" · ")}
                          >
                            <bdi dir="ltr">
                              {fmtTime(s.startTime)}–{fmtTime(s.endTime)}
                            </bdi>
                            <span>{by === "group" ? s.plannedTraining?.title || t("ab.noWorkout") : `${s.groupName}${s.plannedTraining ? "" : ` · ${t("ab.noWorkout")}`}`}</span>
                            {flagged && <AlertTriangle size={12} className="ab-warn" />}
                          </button>
                        );
                      })}
                    </div>
                  );
                })}
              </div>
            );
          })}
        </div>
      </div>

      {hours.length > 0 && (
        <section className="ab-hours">
          <h2>{t("ab.hours")}</h2>
          <table>
            <tbody>
              {hours.map((h) => (
                <tr key={h.name}>
                  <td>{h.name}</td>
                  <td>
                    {Math.round(h.hours * 10) / 10} {t("plan.h")}
                  </td>
                  <td>
                    {h.sessions} {t("pub.sessions")}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      {bulk && (
        <BulkCancel
          groups={groups}
          weekStart={weekStart}
          onClose={() => setBulk(false)}
          onDone={() => {
            setBulk(false);
            load();
          }}
        />
      )}
    </div>
  );
}

/** Cancel every session of the chosen groups between two dates (holiday, closed facility, weather). */
function BulkCancel({ groups, weekStart, onClose, onDone }: { groups: Group[]; weekStart: Date; onClose: () => void; onDone: () => void }) {
  const { t } = useLang();
  const [from, setFrom] = useState(toDateInput(weekStart));
  const [to, setTo] = useState(toDateInput(weekStart));
  const [chosen, setChosen] = useState<Set<string>>(new Set(groups.map((g) => g.id)));
  const [note, setNote] = useState("");
  const [targets, setTargets] = useState<SessionOccurrence[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);

  useEffect(() => {
    let live = true;
    const a = new Date(`${from}T00:00:00`);
    const b = new Date(`${to}T00:00:00`);
    if (isNaN(a.getTime()) || isNaN(b.getTime()) || b < a) {
      setTargets([]);
      return;
    }
    getSessionsRange(a, addDays(b, 1))
      .then((s) => live && setTargets(s.filter((o) => !o.personal && o.status !== "cancelled" && chosen.has(o.groupId))))
      .catch(() => live && setTargets([]));
    return () => {
      live = false;
    };
  }, [from, to, chosen]);

  const toggle = (id: string) =>
    setChosen((prev) => {
      const n = new Set(prev);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });

  const confirm = async () => {
    setBusy(true);
    setError(false);
    try {
      await bulkCancelSessions(
        targets.map((s) => s.id),
        note.trim() || undefined
      );
      onDone();
    } catch {
      setError(true);
      setBusy(false);
    }
  };

  return (
    <div className="bd-overlay" onMouseDown={onClose}>
      <div className="bd-dialog" onMouseDown={(e) => e.stopPropagation()} role="dialog" aria-modal="true">
        <div className="bd-dlg-head">
          <CloudOff size={20} className="bd-dlg-icon" />
          <div className="bd-dlg-title">{t("ab.bulk")}</div>
          <button className="bd-icon-btn" onClick={onClose} aria-label={t("board.close")}>
            <X size={16} />
          </button>
        </div>
        <div className="ab-form">
          <label>
            <span>{t("ab.from")}</span>
            <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
          </label>
          <label>
            <span>{t("ab.to")}</span>
            <input type="date" value={to} min={from} onChange={(e) => setTo(e.target.value)} />
          </label>
          <label className="wide">
            <span>{t("ab.reason")}</span>
            <input type="text" value={note} placeholder={t("ab.reasonHint")} onChange={(e) => setNote(e.target.value)} />
          </label>
          <div className="wide ab-groups">
            {groups.map((g) => (
              <label key={g.id} className="ab-check">
                <input type="checkbox" checked={chosen.has(g.id)} onChange={() => toggle(g.id)} /> {g.name}
              </label>
            ))}
          </div>
        </div>
        <p className="bd-pub-line bd-pub-warn">{t("ab.bulkCount").replace("{n}", String(targets.length))}</p>
        {error && <div className="bd-banner bd-banner-bad">{t("pub.failed")}</div>}
        <div className="bd-dlg-actions">
          <button className="bd-btn bd-btn-primary" disabled={busy || targets.length === 0} onClick={confirm}>
            {t("ab.bulkConfirm")}
          </button>
          <button className="bd-btn" onClick={onClose}>
            {t("board.close")}
          </button>
        </div>
      </div>
    </div>
  );
}
