import { Spinner } from "@/components/shared/Spinner";
import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { ArrowRight, Calendar, Pencil, Plus, Target, TrendingUp, UserMinus, Users } from "lucide-react";
import type { Athlete, Group, GroupAnalytics } from "@/shared/types";
import { getGroup, getGroupAnalytics, updateGroup } from "@/api/group";
import { getAthletes } from "@/api/athlete";
import { createAthleteGroup, deleteAthleteGroup, getAthleteGroupsByGroupId, getGroupMembers } from "@/api/athleteGroup";
import { NotesPanel } from "@/components/shared";
import { groupLabel } from "@/components/groups/labels";
import { useLang } from "@/i18n/LanguageContext";
import { AttendancePanel, LoadPanel, ProgressPanel, rateTone } from "@/components/analytics/panels";
import { AddAthletesDialog, EditGroupDialog } from "./dialogs";
import { DivisionsCard } from "./DivisionsCard";
import { GroupTeamCard } from "./GroupTeamCard";
import { subgroupOf } from "@/pages/Board/splitUtils";
import { GoalDialog } from "@/components/goals/GoalDialog";
import { GoalAthletesDialog } from "@/components/goals/GoalAthletesDialog";
import AttendDaysPicker from "@/components/groups/AttendDays/AttendDaysPicker";
import ReassignDaysDialog from "@/components/groups/AttendDays/ReassignDaysDialog";
import { daysOf, groupDays, strandedOf, withDays } from "@/components/groups/AttendDays/attendDays";
import "./GroupDetails.css";

const DEFAULT_COLOR = "#2563EB";
const DAY_MS = 86_400_000;
const pad = (n: number) => n.toString().padStart(2, "0");

export default function GroupDetails() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { t, lang } = useLang();

  const [group, setGroup] = useState<Group | null>(null);
  const [athletes, setAthletes] = useState<Athlete[]>([]);
  const [analytics, setAnalytics] = useState<GroupAnalytics | null>(null);
  const [everyone, setEveryone] = useState<Athlete[]>([]);
  const [failed, setFailed] = useState(false);

  const [editing, setEditing] = useState(false);
  const [adding, setAdding] = useState(false);
  const [addingGoal, setAddingGoal] = useState(false);
  const [planningGoal, setPlanningGoal] = useState<any>(null);
  // the group's days changed and some athletes were kept on a day that is gone: their days before, for the suggestion
  const [reassign, setReassign] = useState<number[] | null>(null);
  const [daysError, setDaysError] = useState(false);

  const load = useCallback(async () => {
    if (!id) return;
    // one retry: a request that lands while the server restarts or is busy should not leave the page broken
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const [g, members] = await Promise.all([getGroup(id), getGroupMembers(id)]);
        setGroup(g);
        setAthletes(members);
        setFailed(false);
        // analytics are secondary: the page still works without them
        getGroupAnalytics(g.id).then(setAnalytics).catch((err) => console.error("Failed to load analytics:", err));
        return;
      } catch (err) {
        console.error("Failed to load group:", err);
        if (attempt === 0) await new Promise((r) => setTimeout(r, 800));
      }
    }
    setFailed(true);
  }, [id]);

  useEffect(() => {
    load();
  }, [load]);

  if (failed) {
    return (
      <div className="gd-message">
        {t("gd.loadFailed")}
        <div>
          <button className="gd-btn" onClick={() => { setFailed(false); load(); }}>{t("gd.retry")}</button>
        </div>
      </div>
    );
  }
  if (!group) return <div className="gd-message"><Spinner label={t("common.loading")} /></div>;

  const rateByAthlete = new Map((analytics?.attendance.perAthlete ?? []).map((a) => [a.athleteId, a.rate]));

  const saveGroup = async (data: Group) => {
    const before = groupDays(group);
    const saved: Group = await updateGroup(group.id, data);
    setGroup(saved);
    setEditing(false);
    const after = groupDays(saved);
    const changed = before.join() !== after.join();
    if (changed && Object.keys(strandedOf(saved, athletes.map((a) => a.id))).length) setReassign(before);
  };

  /** an athlete's days with the group (undefined = every session) */
  const saveDays = async (athleteId: string, days: number[] | undefined) => {
    setDaysError(false);
    try {
      const saved: Group = await updateGroup(group.id, { attendDays: withDays(group, athleteId, days) });
      if (!saved?.id) throw new Error("save failed");
      setGroup(saved);
    } catch {
      setDaysError(true);
    }
  };
  const stranded = Object.keys(strandedOf(group, athletes.map((a) => a.id)));

  const openAdd = async () => {
    setEveryone(await getAthletes());
    setAdding(true);
  };

  const addAthletes = async (ids: string[]) => {
    await Promise.all(ids.map((athleteId) => createAthleteGroup({ athleteId, groupId: group.id })));
    setAdding(false);
    await load();
  };

  const removeAthlete = async (athleteId: string) => {
    const relations: { id: string; athleteId: string }[] = await getAthleteGroupsByGroupId(group.id);
    const relation = relations.find((r) => r.athleteId === athleteId);
    if (relation) await deleteAthleteGroup(relation.id);
    await load();
  };

  // goals are goal_events (doc 18 §6): the dialog writes through /goals, then the group is reloaded
  const goalSaved = async () => {
    setGroup(await getGroup(group.id));
    setAddingGoal(false);
  };

  // ---- derived numbers ----
  const goals = [...(group.goals ?? [])].sort((a, b) => (a.date ?? "").localeCompare(b.date ?? ""));
  const daysLeft = (date?: string) => (date ? Math.ceil((new Date(date).getTime() - Date.now()) / DAY_MS) : null);
  const nextGoal = goals.find((g) => (daysLeft(g.date) ?? -1) >= 0);
  const thisWeek = analytics?.volume[analytics.volume.length - 1];
  const rate = analytics?.attendance.rate ?? null;
  const initials = (name: string) =>
    name.trim().split(/\s+/).map((p) => p[0]).join("").slice(0, 2);

  const schedule = [...group.schedule].sort((a, b) => a.day - b.day);

  return (
    <div className="gd-page">
      {/* ---------- header ---------- */}
      <Link to="/groups" className="gd-back">
        <ArrowRight size={16} />
        {t("nav.groups")}
      </Link>

      <header className="gd-header">
        <div className="gd-title">
          <span className="gd-dot" style={{ background: group.color || DEFAULT_COLOR }} />
          <h1>{group.name}</h1>
          {group.level && <span className="gd-chip teal">{groupLabel(t, "group.level", group.level)}</span>}
          {group.sport && <span className="gd-chip dim">{groupLabel(t, "group.sport", group.sport)}</span>}
        </div>

        <div className="gd-header-actions">
          <button className="gd-btn" onClick={() => navigate(`/schedule/group/${group.id}`)}>
            <Calendar size={16} />
            {t("groups.calendar")}
          </button>
          <button className="gd-btn" onClick={() => setEditing(true)}>
            <Pencil size={16} />
            {t("gd.editDetails")}
          </button>
        </div>

        <div className="gd-meta">
          <span>
            {group.coach || t("groups.noCoach")}
            {group.coachInactive && ` (${t("gt.inactive")})`}
          </span>
          {schedule.map((s, i) => (
            <span className="gd-slot" key={i}>
              {t(`day.full.${s.day}`)} {pad(s.start.hour)}:{pad(s.start.min)}
              {s.end && `–${pad(s.end.hour)}:${pad(s.end.min)}`}
              {!!s.sports?.length && ` · ${s.sports.map((sp) => t(`dv.sport.${sp}`)).join(" + ")}`}
            </span>
          ))}
        </div>
      </header>

      {/* ---------- key numbers ---------- */}
      <div className="gd-kpis">
        <div className="gd-kpi">
          <div className="gd-kpi-icon">
            <Users size={20} />
          </div>
          <div>
            <div className="gd-kpi-value">{group.maxAthletes ? `${athletes.length}/${group.maxAthletes}` : athletes.length}</div>
            <div className="gd-kpi-label">{t("groups.athletes")}</div>
          </div>
        </div>

        <div className="gd-kpi">
          <div className="gd-kpi-icon">
            <TrendingUp size={20} />
          </div>
          <div>
            <div className={`gd-kpi-value ${rateTone(rate)}`}>{rate === null ? "—" : `${Math.round(rate * 100)}%`}</div>
            <div className="gd-kpi-label">{t("gd.kpiAttendance").replace("{n}", String(analytics?.windowDays ?? 60))}</div>
          </div>
        </div>

        <div className="gd-kpi">
          <div className="gd-kpi-icon">
            <Calendar size={20} />
          </div>
          <div>
            <div className="gd-kpi-value">{thisWeek ? thisWeek.sessions : "—"}</div>
            <div className="gd-kpi-label">{t("gd.kpiWeek")}</div>
          </div>
        </div>

        <div className="gd-kpi">
          <div className="gd-kpi-icon">
            <Target size={20} />
          </div>
          <div>
            <div className="gd-kpi-value">{nextGoal ? t("gd.inDays").replace("{n}", String(daysLeft(nextGoal.date))) : "—"}</div>
            <div className="gd-kpi-label">{nextGoal ? nextGoal.title : t("gd.noGoal")}</div>
          </div>
        </div>
      </div>

      {/* ---------- analysis + people ---------- */}
      <div className="gd-board">
        <div className="gd-col">
          <AttendancePanel analytics={analytics} />
          <LoadPanel volume={analytics?.volume} />
          <ProgressPanel athletes={athletes} />
        </div>

        <div className="gd-col">
          <section className="gd-card">
            <div className="gd-card-head">
              <h3>{t("gd.athletes")}</h3>
              <button className="gd-icon-btn accent" onClick={openAdd} title={t("gd.addAthletes")} aria-label={t("gd.addAthletes")}>
                <Plus size={18} />
              </button>
            </div>

            {athletes.length === 0 && <div className="gd-empty">{t("gd.noAthletes")}</div>}
            {stranded.length > 0 && (
              <div className="gd-days-warn" role="status">
                <span>{t("ad.strandedBanner").replace("{n}", String(stranded.length))}</span>
                <button className="gd-link" onClick={() => setReassign([])}>
                  {t("ad.reassign.open")}
                </button>
              </div>
            )}
            {daysError && <div className="gd-days-warn bad">{t("ad.saveFailed")}</div>}
            <div className="gd-people">
              {athletes.map((a) => {
                const r = rateByAthlete.get(a.id) ?? null;
                return (
                  <div className="gd-person" key={a.id}>
                    <div className="gd-avatar">{initials(a.name)}</div>
                    <div className="gd-person-main">
                      <Link to={`/athletes/${a.id}`} className="gd-person-name">
                        {a.name}
                      </Link>
                      <div className="gd-person-levels">
                        <AttendDaysPicker days={daysOf(group, a.id)} groupDays={groupDays(group)} quiet onChange={(d) => saveDays(a.id, d)} />
                        {(group.divisions ?? []).map((d) => {
                          const sub = subgroupOf(d, null, a.id);
                          return sub ? (
                            <span key={d.id} className="gd-level-tag" style={{ borderInlineStartColor: sub.color ?? "#2563EB" }} title={d.name}>
                              {sub.name}
                            </span>
                          ) : null;
                        })}
                      </div>
                    </div>
                    <span className={`gd-pill ${rateTone(r)}`} title={t("gd.athleteRate")}>
                      {r === null ? "—" : `${Math.round(r * 100)}%`}
                    </span>
                    <button className="gd-icon-btn gd-remove" onClick={() => removeAthlete(a.id)} title={t("gd.remove")} aria-label={t("gd.remove")}>
                      <UserMinus size={16} />
                    </button>
                  </div>
                );
              })}
            </div>
          </section>

          <GroupTeamCard group={group} />
        </div>

        <div className="gd-col">
          <DivisionsCard group={group} athletes={athletes} onSaved={setGroup} />

          <section className="gd-card">
            <div className="gd-card-head">
              <h3>{t("gd.goals")}</h3>
              <button className="gd-icon-btn accent" onClick={() => setAddingGoal(true)} title={t("gd.addGoal")} aria-label={t("gd.addGoal")}>
                <Plus size={18} />
              </button>
            </div>

            {goals.length === 0 && <div className="gd-empty">{t("gd.goalsEmpty")}</div>}
            {goals.map((g) => {
              const left = daysLeft(g.date);
              return (
                <div className="gd-goal gd-goal-click" key={g.id} onClick={() => setPlanningGoal(g)} title={t("goal.planFor")}>
                  <div className="gd-goal-main">
                    <div className="gd-goal-title">{(g as { priority?: string }).priority ? `${(g as { priority?: string }).priority} · ` : ""}{g.title}</div>
                    <div className="gd-goal-sub">
                      {[g.location, g.date && new Date(g.date).toLocaleDateString(lang)].filter(Boolean).join(" · ")}
                    </div>
                  </div>
                  {left !== null && <span className={`gd-pill ${left < 0 ? "none" : left <= 14 ? "warn" : "ok"}`}>{left < 0 ? t("gd.passed") : t("gd.inDays").replace("{n}", String(left))}</span>}
                </div>
              );
            })}
          </section>

          <NotesPanel targetType="GROUP" targetId={group.id} collapsible={false} />
        </div>
      </div>

      {editing && <EditGroupDialog group={group} onSave={saveGroup} onClose={() => setEditing(false)} />}
      {adding && <AddAthletesDialog all={everyone} members={athletes} onAdd={addAthletes} onClose={() => setAdding(false)} />}
      {reassign && (
        <ReassignDaysDialog
          group={group}
          oldDays={reassign}
          members={athletes.map((a) => a.id)}
          nameOf={(id) => athletes.find((a) => a.id === id)?.name ?? id}
          onSaved={(g) => {
            setGroup(g);
            setReassign(null);
          }}
          onClose={() => setReassign(null)}
        />
      )}
      {planningGoal && <GoalAthletesDialog goal={planningGoal} onClose={() => setPlanningGoal(null)} />}
      {addingGoal && (
        <GoalDialog
          fixedOwner={{ type: "group", id: group.id }}
          defaultDate={new Date().toISOString().slice(0, 10)}
          onClose={() => setAddingGoal(false)}
          onSaved={goalSaved}
        />
      )}
    </div>
  );
}
