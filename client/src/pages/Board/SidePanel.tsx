import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { AlertTriangle, BarChart3, ChevronLeft, ChevronRight, ExternalLink, Flag, HeartPulse, MessageSquareText, PanelLeftClose, PanelLeftOpen, Repeat, Search, Target, Timer, User, Users, X } from "lucide-react";
import type { Athlete, GoalEvent, Group, SessionOccurrence } from "@/shared/types";
import type { AthleteMembership } from "@/shared/types/membership";
import type { Note } from "@/shared/types/note";
import { getSessionsRange } from "@/api/sessions";
import { getGoals } from "@/api/goals";
import { createNote, getRecentNotesByTarget } from "@/api/notes";
import { ZonesTable } from "@/components/athletes";
import { getLoadMethod } from "@/load/loadEngine";
import { useLang } from "@/i18n/LanguageContext";
import { addDays, canFeedback, currentFeedback, effective, isoWeek, toDateInput } from "./boardUtils";
import "./SidePanel.css";

export type PanelMode = "grp" | "ath";

const DAY_MS = 86_400_000;
const WEEKS = 4;
const RACE_SOON_DAYS = 30;
const RECENT_KEY = "bd.recent";
type Sport = "swim" | "run" | "bike";
const SPORTS: Sport[] = ["swim", "run", "bike"];

const injured = (a: Athlete) => a.injured === true || !!a.injuries;
const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0])
    .join("");
const daysUntil = (date: string) => {
  const [y, m, d] = date.slice(0, 10).split("-").map(Number);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  return Math.round((new Date(y, m - 1, d).getTime() - today.getTime()) / DAY_MS);
};
const ageOf = (a: Athlete) => {
  if (!a.birthDate) return a.age;
  const b = new Date(a.birthDate);
  const now = new Date();
  return now.getFullYear() - b.getFullYear() - (now < new Date(now.getFullYear(), b.getMonth(), b.getDate()) ? 1 : 0);
};
const secondsToTime = (sec: number) => `${Math.floor(sec / 60)}:${Math.round(sec % 60).toString().padStart(2, "0")}`;
const one = (n: number) => (Math.round(n * 10) / 10).toString();

/** recently picked athletes / groups ("a:<id>" | "g:<id>"), newest first */
function readRecent(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(RECENT_KEY) ?? "[]");
    return Array.isArray(v) ? v.filter((x) => typeof x === "string") : [];
  } catch {
    return [];
  }
}

interface WeekBar {
  monday: Date;
  planned: number;
  done: number;
}
interface History {
  weeks: WeekBar[];
  past: number;
  completed: number;
  noFeedback: number;
  rpe: number | null;
  recent: { occ: SessionOccurrence; status?: string; rpe?: number; note?: string }[];
}

/**
 * The last weeks of the athlete / group from the same sessions the board shows. Planned = the load engine on what was
 * planned for them; done = that load for sessions marked done or with changes, half of it for "partly".
 */
function useHistory(weekStart: Date, groupId: string, athleteId: string, athleteName: string, refreshKey: unknown): History | null {
  // the sessions loaded and for which week / athlete: a reload after feedback keeps the old ones until it is back
  const key = `${weekStart.getTime()}|${athleteId}`;
  const [loaded, setLoaded] = useState<{ key: string; list: SessionOccurrence[] } | null>(null);
  useEffect(() => {
    let live = true;
    const k = `${weekStart.getTime()}|${athleteId}`;
    getSessionsRange(addDays(weekStart, -7 * (WEEKS - 1)), addDays(weekStart, 7), { athleteId: athleteId || undefined })
      .then((l) => live && setLoaded({ key: k, list: l.filter((s) => !s.postponedOut && s.status !== "cancelled") }))
      .catch(() => live && setLoaded({ key: k, list: [] }));
    return () => {
      live = false;
    };
  }, [weekStart, athleteId, refreshKey]);
  const list = loaded?.key === key ? loaded.list : null;

  return useMemo(() => {
    if (!list) return null;
    const method = getLoadMethod();
    const athlete = athleteId ? { id: athleteId, name: athleteName } : undefined;
    const sessions = list.filter((s) => athleteId || !groupId || s.groupId === groupId);
    const weeks: WeekBar[] = Array.from({ length: WEEKS }, (_, i) => ({ monday: addDays(weekStart, -7 * (WEEKS - 1 - i)), planned: 0, done: 0 }));
    let past = 0,
      completed = 0,
      noFeedback = 0;
    const rpes: number[] = [];
    const recent: History["recent"] = [];
    for (const s of sessions) {
      const start = new Date(s.startTime).getTime();
      const wi = weeks.findIndex((w) => start >= w.monday.getTime() && start < addDays(w.monday, 7).getTime());
      if (wi < 0) continue;
      const { training, scale } = effective(s, !!athleteId);
      const load = method.of({ ...s, plannedTraining: training }) * scale;
      weeks[wi].planned += load;
      if (!canFeedback(s)) continue;
      past += 1;
      const { fb, given } = currentFeedback(s, athlete);
      if (fb.status === "done" || fb.status === "modified") weeks[wi].done += load;
      if (fb.status === "partial") weeks[wi].done += load / 2;
      if (fb.status && fb.status !== "not_done") completed += 1;
      if (!fb.status) noFeedback += 1;
      if (fb.rpe) rpes.push(fb.rpe);
      if (given) recent.push({ occ: s, status: fb.status, rpe: fb.rpe, note: fb.note });
    }
    recent.sort((a, b) => b.occ.startTime.localeCompare(a.occ.startTime));
    return {
      weeks,
      past,
      completed,
      noFeedback,
      rpe: rpes.length ? rpes.reduce((a, b) => a + b, 0) / rpes.length : null,
      recent: recent.slice(0, 3),
    };
  }, [list, weekStart, groupId, athleteId, athleteName]);
}

function Weeks({ h }: { h: History | null }) {
  const { t } = useLang();
  const unit = t(getLoadMethod().unitKey);
  if (!h) return <div className="sp-muted">…</div>;
  const max = Math.max(0.01, ...h.weeks.flatMap((w) => [w.planned, w.done]));
  return (
    <>
      <div className="sp-weeks">
        {h.weeks.map((w, i) => {
          const cur = i === h.weeks.length - 1; // the week the board shows
          return (
            <div key={w.monday.toISOString()} className={`sp-wk${cur ? " cur" : ""}`} title={`${t("sp.planned")} ${one(w.planned)} ${unit} · ${t("sp.done")} ${one(w.done)} ${unit}`}>
              <div className="sp-bars">
                <i className="pl" style={{ height: `${(w.planned / max) * 100}%` }} />
                <i className="dn" style={{ height: `${(w.done / max) * 100}%` }} />
              </div>
              <span>{isoWeek(addDays(w.monday, 3))}</span>
            </div>
          );
        })}
      </div>
      <div className="sp-legend">
        <span>
          <i className="pl" />
          {t("sp.planned")}
        </span>
        <span>
          <i className="dn" />
          {t("sp.done")}
        </span>
      </div>
      <div className="sp-kpis">
        <div>
          <b>
            {h.completed}/{h.past}
          </b>
          <span>{t("sp.completed")}</span>
        </div>
        <div>
          <b>{h.rpe === null ? "—" : h.rpe.toFixed(1)}</b>
          <span>{t("sp.avgRpe")}</span>
        </div>
        <div>
          <b>{h.noFeedback}</b>
          <span>{t("sp.noFeedback")}</span>
        </div>
      </div>
    </>
  );
}

function RecentFeedback({ h }: { h: History | null }) {
  const { t, lang } = useLang();
  if (!h?.recent.length) return null;
  return (
    <section className="sp-sec">
      <h4>
        <MessageSquareText size={13} /> {t("sp.recentFeedback")}
      </h4>
      {h.recent.map(({ occ, status, rpe, note }) => (
        <div key={occ.id} className="sp-fb">
          <span className={`sp-fb-st st-${status ?? "none"}`} />
          <div>
            <div className="sp-fb-t">
              {occ.plannedTraining?.title || occ.groupName || occ.title}
              {rpe ? <span className="sp-rpe">RPE {rpe}</span> : null}
            </div>
            <div className="sp-fb-m">
              {new Date(occ.startTime).toLocaleDateString(lang, { weekday: "short", day: "numeric", month: "numeric" })}
              {status ? ` · ${t(`fb.status.${status}`)}` : ""}
            </div>
            {note && <div className="sp-fb-n">{note}</div>}
          </div>
        </div>
      ))}
    </section>
  );
}

/** Focus / profile notes + the latest notes of the athlete or group, and a box to add one. */
function NotesSection({ targetType, targetId, title, lines }: { targetType: "ATHLETE" | "GROUP"; targetId: string; title: string; lines: { label?: string; text: string }[] }) {
  const { t } = useLang();
  const [notes, setNotes] = useState<Note[]>([]);
  const [draft, setDraft] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    let live = true;
    getRecentNotesByTarget(targetType, targetId, 3)
      .then((n) => live && setNotes(n))
      .catch(() => {}); // notes are optional here
    return () => {
      live = false;
    };
  }, [targetType, targetId]);
  const save = async () => {
    const text = draft?.trim();
    if (!text) return setDraft(null);
    setSaving(true);
    try {
      const note = await createNote({ title: text.split("\n")[0].slice(0, 60), description: text, category: "General", targetType, targetId });
      setNotes((n) => [note, ...n].slice(0, 3));
      setDraft(null);
    } finally {
      setSaving(false);
    }
  };
  return (
    <section className="sp-sec">
      <h4>
        <Target size={13} /> {title}
      </h4>
      {lines.map((l, i) => (
        <div key={i} className="sp-txt">
          {l.label && <b>{l.label} </b>}
          {l.text}
        </div>
      ))}
      {notes.map((n) => (
        <div key={n.id} className="sp-txt sp-note">
          {n.description || n.title}
        </div>
      ))}
      {draft === null ? (
        <button className="sp-addnote" onClick={() => setDraft("")}>
          + {t("sp.addNote")}
        </button>
      ) : (
        <div className="sp-noteform">
          <textarea autoFocus rows={3} value={draft} onChange={(e) => setDraft(e.target.value)} placeholder={t("sp.notePlaceholder")} />
          <div>
            <button className="sp-btn" onClick={() => setDraft(null)} disabled={saving}>
              {t("sp.cancel")}
            </button>
            <button className="sp-btn primary" onClick={save} disabled={saving || !draft.trim()}>
              {t("sp.save")}
            </button>
          </div>
        </div>
      )}
    </section>
  );
}

function GoalRow({ g, sub }: { g: GoalEvent; sub?: string }) {
  const { t } = useLang();
  const n = daysUntil(g.date);
  return (
    <div className="sp-goal">
      <div className="sp-cd">
        <b>{n}</b>
        <span>{t("sp.days")}</span>
      </div>
      <div>
        <div className="sp-goal-t">
          {g.title}
          {g.priority ? ` · ${g.priority}` : ""}
        </div>
        <div className="sp-goal-s">
          {Number(g.date.slice(8, 10))}.{Number(g.date.slice(5, 7))}
          {g.target ? ` · ${g.target}` : ""}
          {sub ? ` · ${sub}` : ""}
        </div>
      </div>
    </div>
  );
}

function AthleteBody({ a, groupName, goals, weekStart, refreshKey }: { a: Athlete; groupName: string; goals: GoalEvent[]; weekStart: Date; refreshKey: unknown }) {
  const { t, lang } = useLang();
  const h = useHistory(weekStart, "", a.id, a.name, refreshKey);
  const zoneSports = SPORTS.filter((s) => (a.zones as Record<string, unknown> | undefined)?.[s]);
  const [zoneSport, setZoneSport] = useState<Sport | null>(null);
  const zs = zoneSport && zoneSports.includes(zoneSport) ? zoneSport : zoneSports[0];
  const next = goals[0];

  // the latest result of each test, with the change from the one before it
  const tests = useMemo(() => {
    const byType = new Map<string, NonNullable<Athlete["tests"]>>();
    for (const x of [...(a.tests ?? [])].sort((p, q) => (q.date ?? "").localeCompare(p.date ?? ""))) {
      const k = `${x.sport}|${x.type}`;
      byType.set(k, [...(byType.get(k) ?? []), x]);
    }
    return [...byType.values()]
      .map((l) => ({ last: l[0], prev: l[1] }))
      .sort((p, q) => (q.last.date ?? "").localeCompare(p.last.date ?? ""))
      .slice(0, 4);
  }, [a.tests]);
  const fmt = (sport: string, v: number) => (sport === "bike" ? `${v}W` : secondsToTime(v));

  const injuryText = a.injuryType || a.injuries;
  const returnIn = a.injuryReturnDate ? daysUntil(a.injuryReturnDate) : null;
  const lines = [a.focus && { label: t("sp.focus"), text: a.focus }, a.notes && { text: a.notes }].filter(Boolean) as { label?: string; text: string }[];

  return (
    <div className="sp-scroll">
      {injured(a) && (
        <div className="sp-alert inj">
          <AlertTriangle size={15} />
          <div>
            <b>
              {t("sp.injury")}
              {injuryText ? `: ${injuryText}` : ""}
            </b>
            {a.injuryReturnDate && (
              <div>
                {t("sp.returns")} {new Date(a.injuryReturnDate).toLocaleDateString(lang, { day: "numeric", month: "numeric" })}
                {returnIn !== null && returnIn > 0 ? ` (${t("sp.inDays").replace("{n}", String(returnIn))})` : ""}
              </div>
            )}
            {a.injuryNotes && <div>{a.injuryNotes}</div>}
          </div>
        </div>
      )}
      {a.limitations && (
        <div className="sp-alert lim">
          <AlertTriangle size={15} />
          <div>
            <b>{t("sp.limitation")}:</b> {a.limitations}
          </div>
        </div>
      )}

      <NotesSection key={a.id} targetType="ATHLETE" targetId={a.id} title={t("sp.focusNotes")} lines={lines} />

      {next && (
        <section className="sp-sec">
          <h4>
            <Flag size={13} /> {t("sp.nextGoal")}
          </h4>
          <GoalRow g={next} sub={next.ownerType === "group" ? groupName : undefined} />
        </section>
      )}

      {zs && (
        <section className="sp-sec sp-zones">
          <h4>
            <HeartPulse size={13} /> {t("sp.zones")}
            {zoneSports.length > 1 ? (
              <button className="sp-more" onClick={() => setZoneSport(zoneSports[(zoneSports.indexOf(zs) + 1) % zoneSports.length])}>
                {t(`group.sport.${zs}`)} <Repeat size={11} />
              </button>
            ) : (
              <span className="sp-more static">{t(`group.sport.${zs}`)}</span>
            )}
          </h4>
          <ZonesTable zones={a.zones} sport={zs} />
        </section>
      )}

      {tests.length > 0 && (
        <section className="sp-sec">
          <h4>
            <Timer size={13} /> {t("sp.tests")}
          </h4>
          <div className="sp-tests">
            {tests.map(({ last, prev }) => {
              const better = prev && (last.sport === "bike" ? last.value > prev.value : last.value < prev.value);
              return (
                <div key={last.id} className="sp-test">
                  <div className="v">
                    <bdi dir="ltr">{fmt(last.sport, last.value)}</bdi>
                    {better && <span className="up">▲</span>}
                  </div>
                  <div className="l">
                    {t(`group.sport.${last.sport}`)} · {last.type}
                  </div>
                  {last.date && <div className="d">{new Date(last.date).toLocaleDateString(lang, { day: "numeric", month: "numeric", year: "2-digit" })}</div>}
                </div>
              );
            })}
          </div>
        </section>
      )}

      <section className="sp-sec">
        <h4>
          <BarChart3 size={13} /> {t("sp.weeks")}
        </h4>
        <Weeks h={h} />
      </section>

      <RecentFeedback h={h} />
    </div>
  );
}

function GroupBody({
  group,
  members,
  goals,
  groupNames,
  weekStart,
  refreshKey,
  onPickAthlete,
}: {
  group?: Group;
  members: Athlete[];
  goals: GoalEvent[];
  groupNames: Map<string, string>;
  weekStart: Date;
  refreshKey: unknown;
  onPickAthlete: (id: string) => void;
}) {
  const { t, lang } = useLang();
  const h = useHistory(weekStart, group?.id ?? "", "", "", refreshKey);
  const attention = members.filter((a) => injured(a) || a.limitations);
  return (
    <div className="sp-scroll">
      <section className="sp-sec">
        <h4>
          <AlertTriangle size={13} /> {t("sp.attention")}
        </h4>
        {attention.length === 0 ? (
          <div className="sp-muted">{t("sp.allClear")}</div>
        ) : (
          attention.map((a) => (
            <button key={a.id} className="sp-who" onClick={() => onPickAthlete(a.id)}>
              <span className="sp-av sm">{initials(a.name)}</span>
              {a.name}
              {injured(a) ? (
                <span className="sp-tag inj">
                  {t("sp.injury")}
                  {a.injuryReturnDate ? ` · ${t("sp.back")} ${new Date(a.injuryReturnDate).toLocaleDateString(lang, { day: "numeric", month: "numeric" })}` : ""}
                </span>
              ) : (
                <span className="sp-tag lim" title={a.limitations}>
                  {t("sp.limitation")}
                </span>
              )}
            </button>
          ))
        )}
      </section>

      {goals.length > 0 && (
        <section className="sp-sec">
          <h4>
            <Flag size={13} /> {t("sp.goals")}
          </h4>
          {goals.slice(0, 3).map((g) => (
            <GoalRow key={g.id} g={g} sub={!group ? (g.ownerType === "group" ? groupNames.get(g.ownerId) : members.find((a) => a.id === g.ownerId)?.name) : undefined} />
          ))}
        </section>
      )}

      <section className="sp-sec">
        <h4>
          <BarChart3 size={13} /> {t("sp.weeks")}
        </h4>
        <Weeks h={h} />
      </section>

      {group && <NotesSection key={group.id} targetType="GROUP" targetId={group.id} title={t("sp.groupNotes")} lines={group.description ? [{ text: group.description }] : []} />}
    </div>
  );
}

/**
 * The board's side panel: choose a group or an athlete (it replaces those two filters), then see what matters while
 * planning for them: injury and limitations, focus and notes, the next goal, zones, tests, the last weeks and feedback.
 */
export default function SidePanel({
  mode,
  onMode,
  groups,
  athletes,
  memberships,
  groupId,
  athleteId,
  onPickGroup,
  onPickAthlete,
  weekStart,
  refreshKey,
  open,
  onOpen,
  view,
}: {
  mode: PanelMode;
  onMode: (m: PanelMode) => void;
  groups: Group[];
  athletes: Athlete[];
  memberships: AthleteMembership[];
  groupId: string;
  athleteId: string;
  onPickGroup: (id: string) => void;
  onPickAthlete: (id: string) => void;
  weekStart: Date;
  /** changes when the board reloads its sessions (feedback written, session moved): the history follows */
  refreshKey: unknown;
  open: boolean;
  onOpen: (open: boolean) => void;
  /** the board's view: the panel takes the height of the hours grid or of the day cards */
  view: "grid" | "cards";
}) {
  const { t } = useLang();
  const navigate = useNavigate();
  const [ddOpen, setDdOpen] = useState(false);
  const [q, setQ] = useState("");
  const [goals, setGoals] = useState<GoalEvent[]>([]);
  const [recent, setRecent] = useState<string[]>(readRecent);

  const active = useMemo(() => athletes.filter((a) => a.status !== "inactive").sort((a, b) => a.name.localeCompare(b.name)), [athletes]);
  const groupNames = useMemo(() => new Map(groups.map((g) => [g.id, g.name])), [groups]);
  const groupsOf = useMemo(() => {
    const m = new Map<string, string[]>();
    for (const r of memberships) if (!r.leftAt) m.set(r.athleteId, [...(m.get(r.athleteId) ?? []), r.groupId]);
    return m;
  }, [memberships]);

  // upcoming goals of everyone (the next 4 months), for the tags in the picker and the panel
  useEffect(() => {
    const today = new Date();
    getGoals(toDateInput(today), toDateInput(addDays(today, 120)))
      .then((l) => setGoals(l.filter((g) => daysUntil(g.date) >= 0).sort((a, b) => a.date.localeCompare(b.date))))
      .catch(() => setGoals([]));
  }, []);
  const goalsOfAthlete = (id: string) => {
    const gs = groupsOf.get(id) ?? [];
    return goals.filter((g) => (g.ownerType === "athlete" ? g.ownerId === id : gs.includes(g.ownerId)));
  };

  // remember what was picked (newest first)
  const remember = (key: string) =>
    setRecent((r) => {
      const next = [key, ...r.filter((x) => x !== key)].slice(0, 6);
      localStorage.setItem(RECENT_KEY, JSON.stringify(next));
      return next;
    });
  const goAthlete = (id: string) => {
    if (id) remember(`a:${id}`);
    onPickAthlete(id);
  };
  const goGroup = (id: string) => {
    if (id) remember(`g:${id}`);
    onPickGroup(id);
  };

  const athlete = active.find((a) => a.id === athleteId) ?? athletes.find((a) => a.id === athleteId);
  const group = groups.find((g) => g.id === groupId);
  const athleteGroup = athlete ? (groupsOf.get(athlete.id) ?? [])[0] : undefined;

  // previous / next athlete: within the athlete's (first) group, else among those without a group
  const siblings = useMemo(() => (athlete ? active.filter((a) => ((groupsOf.get(a.id) ?? [])[0] ?? "") === (athleteGroup ?? "")) : []), [athlete, active, groupsOf, athleteGroup]);
  const step = (d: number) => {
    if (siblings.length < 2 || !athlete) return;
    const i = siblings.findIndex((a) => a.id === athlete.id);
    goAthlete(siblings[(i + d + siblings.length) % siblings.length].id);
  };

  // the picker list, by group; athletes in no group at the end
  const sections = useMemo(() => {
    const match = (a: Athlete) => !q.trim() || a.name.toLowerCase().includes(q.trim().toLowerCase());
    const out = groups.map((g) => ({ key: g.id, title: g.name, list: active.filter((a) => (groupsOf.get(a.id) ?? []).includes(g.id) && match(a)) }));
    out.push({ key: "", title: t("sp.noGroup"), list: active.filter((a) => !(groupsOf.get(a.id) ?? []).length && match(a)) });
    return out.filter((s) => s.list.length);
  }, [groups, active, groupsOf, q, t]);

  const pick = (id: string) => {
    goAthlete(id);
    setDdOpen(false);
    setQ("");
  };

  const members = group ? active.filter((a) => (groupsOf.get(a.id) ?? []).includes(group.id)) : active;
  const groupGoals = group ? goals.filter((g) => g.ownerType === "group" && g.ownerId === group.id) : goals;
  const recentChips = recent
    .filter((k) => k !== (athleteId ? `a:${athleteId}` : `g:${groupId}`))
    .map((k) => {
      const id = k.slice(2);
      if (k.startsWith("a:")) {
        const a = active.find((x) => x.id === id);
        return a && { key: k, label: a.name, group: false, go: () => goAthlete(id) };
      }
      const g = groups.find((x) => x.id === id);
      return g && { key: k, label: g.name, group: true, go: () => goGroup(id) };
    })
    .filter(Boolean)
    .slice(0, 3) as { key: string; label: string; group: boolean; go: () => void }[];

  const who = mode === "ath" ? athlete?.name || t("sp.pickAthlete") : group?.name || t("sp.allGroups");

  if (!open) {
    return (
      <button className="sp-closed" onClick={() => onOpen(true)} title={t("sp.expand")}>
        <PanelLeftOpen size={15} />
        <span>{who}</span>
      </button>
    );
  }

  const age = athlete ? ageOf(athlete) : undefined;
  // searching happens inside the panel: the name box becomes the search box and the list takes the panel's body
  const searching = mode === "ath" && (ddOpen || !athlete);
  const closeSearch = () => {
    setDdOpen(false);
    setQ("");
  };

  return (
    <aside className={`sp-panel ${view}`}>
      <div className="sp-sel">
        <div className="sp-top">
          <div className="sp-mode" role="tablist">
            <button role="tab" aria-selected={mode === "grp"} className={mode === "grp" ? "on" : ""} onClick={() => onMode("grp")}>
              <Users size={14} /> {t("sp.groups")}
            </button>
            <button role="tab" aria-selected={mode === "ath"} className={mode === "ath" ? "on" : ""} onClick={() => onMode("ath")}>
              <User size={14} /> {t("sp.athletes")}
            </button>
          </div>
          {mode === "ath" && athlete && (
            <button className="sp-ib" onClick={() => navigate(`/athletes/${athlete.id}`)} title={t("sp.profile")} aria-label={t("sp.profile")}>
              <ExternalLink size={14} />
            </button>
          )}
          {mode === "grp" && group && (
            <button className="sp-ib" onClick={() => navigate(`/groups/${group.id}`)} title={t("sp.openGroup")} aria-label={t("sp.openGroup")}>
              <ExternalLink size={14} />
            </button>
          )}
          <button className="sp-ib" onClick={() => onOpen(false)} title={t("sp.collapse")} aria-label={t("sp.collapse")}>
            <PanelLeftClose size={15} />
          </button>
        </div>

        {mode === "ath" ? (
          <div className="sp-picker">
            <button className="sp-step" onClick={() => step(-1)} disabled={siblings.length < 2} title={t("sp.prev")} aria-label={t("sp.prev")}>
              <ChevronRight size={15} />
            </button>
            {searching ? (
              <div className="sp-searchbox">
                <Search size={15} />
                <input
                  autoFocus
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
                  placeholder={t("sp.search")}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      const first = sections[0]?.list[0];
                      if (first) pick(first.id);
                    }
                    if (e.key === "Escape" && athlete) closeSearch();
                  }}
                />
                {athlete && (
                  <button onClick={closeSearch} title={t("sp.cancel")} aria-label={t("sp.cancel")}>
                    <X size={14} />
                  </button>
                )}
              </div>
            ) : (
              <button className="sp-pick" onClick={() => setDdOpen(true)} title={t("sp.search")}>
                <span className="sp-av">{initials(athlete!.name)}</span>
                <span className="sp-pick-txt">
                  <span className="nm">{athlete!.name}</span>
                  <span className="sub">{[age, athleteGroup ? groupNames.get(athleteGroup) : t("sp.noGroup")].filter(Boolean).join(" · ")}</span>
                </span>
                <Search size={14} className="caret" />
              </button>
            )}
            <button className="sp-step" onClick={() => step(1)} disabled={siblings.length < 2} title={t("sp.next")} aria-label={t("sp.next")}>
              <ChevronLeft size={15} />
            </button>
          </div>
        ) : (
          <div className="sp-gchips">
            <button className={!groupId ? "on" : ""} onClick={() => goGroup("")}>
              {t("sp.all")}
            </button>
            {groups.map((g) => (
              <button key={g.id} className={g.id === groupId ? "on" : ""} onClick={() => goGroup(g.id)} style={{ ["--c" as string]: g.color || "var(--accent)" }}>
                <i />
                {g.name}
              </button>
            ))}
          </div>
        )}

        {recentChips.length > 0 && (
          <div className="sp-recent">
            <span>{t("sp.recent")}</span>
            {recentChips.map((c) => (
              <button key={c.key} onClick={c.go}>
                {c.group && <Users size={11} />}
                {c.label}
              </button>
            ))}
          </div>
        )}
      </div>

      {mode === "ath" ? (
        searching ? (
          <div className="sp-list">
            {sections.map((sec) => (
              <div key={sec.key || "none"}>
                <div className="sp-list-grp">{sec.title}</div>
                {sec.list.map((a) => {
                  const g = goalsOfAthlete(a.id)[0];
                  const soon = g ? daysUntil(g.date) : null;
                  return (
                    <button key={a.id} className={`sp-list-row${a.id === athleteId ? " cur" : ""}`} onClick={() => pick(a.id)}>
                      <span className="sp-av sm">{initials(a.name)}</span>
                      {a.name}
                      <span className="sp-tags">
                        {injured(a) && <span className="sp-tag inj">{t("sp.injury")}</span>}
                        {!injured(a) && a.limitations && <span className="sp-tag lim">{t("sp.limitation")}</span>}
                        {soon !== null && soon <= RACE_SOON_DAYS && (
                          <span className="sp-tag race" title={g!.title}>
                            🏁 {soon}
                          </span>
                        )}
                      </span>
                    </button>
                  );
                })}
              </div>
            ))}
            {!sections.length && <div className="sp-muted pad">{t("sp.noMatch")}</div>}
          </div>
        ) : (
          <AthleteBody key={athlete!.id} a={athlete!} groupName={athleteGroup ? groupNames.get(athleteGroup) ?? "" : ""} goals={goalsOfAthlete(athlete!.id)} weekStart={weekStart} refreshKey={refreshKey} />
        )
      ) : (
        <GroupBody group={group} members={members} goals={groupGoals} groupNames={groupNames} weekStart={weekStart} refreshKey={refreshKey} onPickAthlete={goAthlete} />
      )}
    </aside>
  );
}
