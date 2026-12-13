import { useCallback, useEffect, useState } from "react";
import { CalendarRange, ClipboardCheck, HeartPulse, MapPin, Waves, SlidersHorizontal, Plus, X } from "lucide-react";
import type { Branch, Facility, GoalAlertRule, GoalAlertSettings, GoalPriority, Group, Professional, Season, TestCatalogEntry } from "@/shared/types";
import { getGroups, updateGroup } from "@/api/group";
import { getAthletes } from "@/api/athlete";
import { getGoalAlertSettings, saveGoalAlertSettings } from "@/api/goals";
import { branchesApi, facilitiesApi, getLoadMethodSetting, professionalsApi, seasonsApi, setLoadMethodSetting, testCatalogApi, transitionSeason } from "@/api/orgSettings";
import { getPrograms } from "@/api/program";
import { LOAD_METHODS, setActiveLoadMethod } from "@/load/loadEngine";
import { useLang } from "@/i18n/LanguageContext";
import "./Settings.css";

type Tab = "training" | "seasons" | "branches" | "facilities" | "tests" | "pros";
const TABS: { id: Tab; icon: typeof SlidersHorizontal; label: string }[] = [
  { id: "training", icon: SlidersHorizontal, label: "st.tab.training" },
  { id: "seasons", icon: CalendarRange, label: "st.tab.seasons" },
  { id: "branches", icon: MapPin, label: "st.tab.branches" },
  { id: "facilities", icon: Waves, label: "st.tab.facilities" },
  { id: "tests", icon: ClipboardCheck, label: "st.tab.tests" },
  { id: "pros", icon: HeartPulse, label: "st.tab.pros" },
];

/** Organisation settings (wireframe settings.html): one tab open at a time. */
export default function Settings() {
  const { t } = useLang();
  const [tab, setTab] = useState<Tab>(() => {
    try {
      const saved = localStorage.getItem("st_tab") as Tab | null;
      return saved && TABS.some((x) => x.id === saved) ? saved : "training";
    } catch {
      return "training";
    }
  });
  const pick = (id: Tab) => {
    setTab(id);
    try {
      localStorage.setItem("st_tab", id);
    } catch {
      /* the tab just is not remembered */
    }
  };

  return (
    <div className="st">
      <h1>{t("st.title")}</h1>
      <p className="st-sub">{t("st.sub")}</p>
      <div className="st-tabs" role="tablist">
        {TABS.map((x) => (
          <button key={x.id} role="tab" aria-selected={tab === x.id} className={tab === x.id ? "on" : ""} onClick={() => pick(x.id)}>
            <x.icon size={16} /> {t(x.label)}
          </button>
        ))}
      </div>
      {tab === "training" && <TrainingTab />}
      {tab === "seasons" && <SeasonsTab />}
      {tab === "branches" && <BranchesTab />}
      {tab === "facilities" && <FacilitiesTab />}
      {tab === "tests" && <TestsTab />}
      {tab === "pros" && <ProsTab />}
    </div>
  );
}

/** Loads a list and gives back a reload; failures show as an empty list plus the error flag. */
function useList<T>(fetcher: () => Promise<T[]>) {
  const [items, setItems] = useState<T[]>([]);
  const [failed, setFailed] = useState(false);
  const reload = useCallback(async () => {
    try {
      setItems(await fetcher());
      setFailed(false);
    } catch {
      setFailed(true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    reload();
  }, [reload]);
  return { items, failed, reload };
}

function Card({ title, action, children }: { title: string; action?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="st-card">
      <header>
        <h2>{title}</h2>
        {action}
      </header>
      {children}
    </section>
  );
}

// ---------------------------------------------------------------- training
const PRIORITIES: GoalPriority[] = ["A", "B", "C"];

function TrainingTab() {
  const { t } = useLang();
  const [alerts, setAlerts] = useState<GoalAlertSettings | null>(null);
  const [method, setMethod] = useState("duration");
  const [msg, setMsg] = useState<"" | "saved" | "error">("");

  useEffect(() => {
    getGoalAlertSettings().then(setAlerts).catch(() => setMsg("error"));
    getLoadMethodSetting().then((m) => setMethod(m.method)).catch(() => undefined);
  }, []);

  const set = (p: GoalPriority, patch: Partial<GoalAlertRule>) => setAlerts((prev) => (prev ? { ...prev, [p]: { ...prev[p], ...patch } } : prev));
  const num = (v: string) => Math.max(0, Math.min(365, Math.round(Number(v) || 0)));
  const valid = (r: GoalAlertRule) => r.windowDays >= 1 && r.dangerDays <= r.warningDays && r.warningDays <= r.windowDays;
  const allValid = alerts ? PRIORITIES.every((p) => valid(alerts[p])) : false;

  const saveAlerts = async () => {
    if (!alerts) return;
    try {
      await saveGoalAlertSettings(alerts);
      setMsg("saved");
    } catch {
      setMsg("error");
    }
  };
  const saveMethod = async (id: string) => {
    setMethod(id);
    try {
      await setLoadMethodSetting(id);
      setActiveLoadMethod(id);
      setMsg("saved");
    } catch {
      setMsg("error");
    }
  };

  return (
    <>
      <Card title={t("st.alerts")} action={<button className="st-btn primary" disabled={!allValid} onClick={saveAlerts}>{t("common.save")}</button>}>
        <p className="st-hint">{t("dash.alertSettingsHint")}</p>
        {alerts && (
          <table className="st-table">
            <thead>
              <tr>
                <th />
                <th>{t("dash.alertOn")}</th>
                <th>{t("dash.alertWindow")}</th>
                <th>{t("dash.alertWarning")}</th>
                <th>{t("dash.alertDanger")}</th>
              </tr>
            </thead>
            <tbody>
              {PRIORITIES.map((p) => {
                const r = alerts[p];
                return (
                  <tr key={p} className={valid(r) ? "" : "bad"}>
                    <td><b>{t(`goal.priority.${p}`)}</b></td>
                    <td><input type="checkbox" checked={r.enabled} onChange={(e) => set(p, { enabled: e.target.checked })} /></td>
                    <td><input type="number" min={1} max={365} value={r.windowDays} onChange={(e) => set(p, { windowDays: num(e.target.value) })} /></td>
                    <td><input type="number" min={0} max={365} value={r.warningDays} onChange={(e) => set(p, { warningDays: num(e.target.value) })} /></td>
                    <td><input type="number" min={0} max={365} value={r.dangerDays} onChange={(e) => set(p, { dangerDays: num(e.target.value) })} /></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
        {alerts && !allValid && <div className="st-error">{t("dash.alertInvalid")}</div>}
      </Card>

      <Card title={t("st.load")}>
        <p className="st-hint">{t("st.loadHint")}</p>
        <label className="st-field">
          <span>{t("st.loadMethod")}</span>
          <select value={method} onChange={(e) => saveMethod(e.target.value)}>
            {Object.values(LOAD_METHODS).map((m) => (
              <option key={m.id} value={m.id}>{t(m.labelKey)}</option>
            ))}
          </select>
        </label>
      </Card>

      {msg === "saved" && <div className="st-toast">{t("st.saved")}</div>}
      {msg === "error" && <div className="st-error">{t("board.error")}</div>}
    </>
  );
}

// ---------------------------------------------------------------- seasons
const today = () => new Date().toISOString().slice(0, 10);
const fmtDate = (s: string) => s.split("-").reverse().join(".");
const addYear = (s: string) => `${Number(s.slice(0, 4)) + 1}${s.slice(4)}`;

function SeasonsTab() {
  const { t } = useLang();
  const { items, failed, reload } = useList<Season>(seasonsApi.all);
  const [groups, setGroups] = useState<Group[]>([]);
  const [athletes, setAthletes] = useState<{ id: string }[]>([]);
  const [form, setForm] = useState<{ id?: string; name: string; startDate: string; endDate: string } | null>(null);
  const [next, setNext] = useState<{ name: string; startDate: string; endDate: string; programIds: Set<string> } | null>(null);
  const [programs, setPrograms] = useState<{ id: string; name: string; assigneeName: string }[]>([]);
  const [done, setDone] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);

  useEffect(() => {
    getPrograms().then(setPrograms).catch(() => undefined);
    getGroups().then(setGroups).catch(() => undefined);
    getAthletes().then(setAthletes).catch(() => undefined);
  }, []);

  const active = items.find((s) => s.status === "active");
  const archived = items.filter((s) => s.status === "archived").sort((a, b) => b.startDate.localeCompare(a.startDate));
  const series = groups.reduce((n, g) => n + (g.schedule?.length ?? 0), 0);

  const save = async () => {
    if (!form || !form.name.trim() || !form.startDate || !form.endDate || form.endDate < form.startDate) return;
    const body = { name: form.name.trim(), startDate: form.startDate, endDate: form.endDate, status: "active" as const };
    if (form.id) await seasonsApi.update(form.id, body);
    else await seasonsApi.create(body);
    setForm(null);
    reload();
  };

  return (
    <>
      <Card
        title={t("st.season.current")}
        action={
          <button className="st-btn" onClick={() => setForm(active ? { id: active.id, name: active.name, startDate: active.startDate, endDate: active.endDate } : { name: "", startDate: today(), endDate: today() })}>
            {active ? t("wt.edit") : <><Plus size={14} /> {t("st.season.new")}</>}
          </button>
        }
      >
        {failed && <div className="st-error">{t("board.error")}</div>}
        {active ? (
          <>
            <div className="st-row"><b>{active.name}</b><span className="st-pill ok">{t("st.season.active")}</span></div>
            <p className="st-hint">{fmtDate(active.startDate)} – {fmtDate(active.endDate)}</p>
            <div className="st-stats">
              <div><b>{groups.length}</b><span>{t("st.stat.groups")}</span></div>
              <div><b>{athletes.length}</b><span>{t("st.stat.athletes")}</span></div>
              <div><b>{series}</b><span>{t("st.stat.series")}</span></div>
            </div>
            <button className="st-link" onClick={() => { setForm(null); setDone(null); setNext({ name: "", startDate: addYear(active.startDate), endDate: addYear(active.endDate), programIds: new Set() }); }}>{t("st.season.next")}</button>
            {done !== null && <div className="st-toast">{t("st.season.opened").replace("{n}", String(done))}</div>}
          </>
        ) : (
          <p className="st-hint">{t("st.season.none")}</p>
        )}
        {next && (
          <div className="st-form">
            <label className="st-field"><span>{t("st.season.name")}</span><input value={next.name} placeholder="2027/28" onChange={(e) => setNext({ ...next, name: e.target.value })} /></label>
            <span />
            <label className="st-field"><span>{t("ab.from")}</span><input type="date" value={next.startDate} onChange={(e) => setNext({ ...next, startDate: e.target.value })} /></label>
            <label className="st-field"><span>{t("ab.to")}</span><input type="date" value={next.endDate} min={next.startDate} onChange={(e) => setNext({ ...next, endDate: e.target.value })} /></label>
            <div className="st-field wide">
              <span>{t("st.season.copy")}</span>
              <div className="st-checks">
                <label className="st-check"><input type="checkbox" checked disabled /> {t("st.season.copySnapshot")}</label>
              </div>
              <span className="st-hint">{t("st.season.copyPlans")}</span>
              <div className="st-checks">
                {programs.length === 0 && <span className="st-hint">{t("st.season.noPlans")}</span>}
                {programs.map((p) => (
                  <label key={p.id} className="st-check">
                    <input
                      type="checkbox"
                      checked={next.programIds.has(p.id)}
                      onChange={() => {
                        const ids = new Set(next.programIds);
                        if (ids.has(p.id)) ids.delete(p.id);
                        else ids.add(p.id);
                        setNext({ ...next, programIds: ids });
                      }}
                    />{" "}
                    {p.name} · {p.assigneeName}
                  </label>
                ))}
              </div>
            </div>
            <p className="st-hint wide">{t("st.season.nextNote")}</p>
            {error && <div className="st-error wide">{t("board.error")}</div>}
            <div className="st-actions">
              <button
                className="st-btn primary"
                disabled={busy || !next.name.trim() || !next.startDate || next.endDate < next.startDate}
                onClick={async () => {
                  setBusy(true);
                  setError(false);
                  try {
                    const r = await transitionSeason({ name: next.name.trim(), startDate: next.startDate, endDate: next.endDate, programIds: [...next.programIds] });
                    setDone(r.copiedPrograms);
                    setNext(null);
                    reload();
                  } catch {
                    setError(true);
                  } finally {
                    setBusy(false);
                  }
                }}
              >
                {t("st.season.open")}
              </button>
              <button className="st-btn" onClick={() => setNext(null)}>{t("board.close")}</button>
            </div>
          </div>
        )}
        {form && (
          <div className="st-form">
            <label className="st-field"><span>{t("st.season.name")}</span><input value={form.name} placeholder="2026/27" onChange={(e) => setForm({ ...form, name: e.target.value })} /></label>
            <label className="st-field"><span>{t("ab.from")}</span><input type="date" value={form.startDate} onChange={(e) => setForm({ ...form, startDate: e.target.value })} /></label>
            <label className="st-field"><span>{t("ab.to")}</span><input type="date" value={form.endDate} min={form.startDate} onChange={(e) => setForm({ ...form, endDate: e.target.value })} /></label>
            <div className="st-actions">
              <button className="st-btn primary" onClick={save}>{t("common.save")}</button>
              <button className="st-btn" onClick={() => setForm(null)}>{t("board.close")}</button>
            </div>
            {!form.id && active && <p className="st-hint">{t("st.season.replaceNote")}</p>}
          </div>
        )}
      </Card>

      <Card title={t("st.season.archive")}>
        {archived.length === 0 && <p className="st-hint">{t("st.season.noArchive")}</p>}
        {archived.map((s) => (
          <div key={s.id} className="st-row">
            <b>{s.name}</b>
            <span className="st-hint">{fmtDate(s.startDate)} – {fmtDate(s.endDate)}</span>
            <span className="st-pill">{t("st.season.archived")}</span>
            {s.snapshot && (
              <span className="st-hint">
                {s.snapshot.groups.length} {t("st.stat.groups")} · {s.snapshot.athletes} {t("st.stat.athletes")} · {s.snapshot.groups.reduce((n, g) => n + g.series, 0)} {t("st.stat.series")}
              </span>
            )}
          </div>
        ))}
        {archived.length > 0 && <p className="st-hint">{t("st.season.archiveNote")}</p>}
      </Card>
    </>
  );
}

// ---------------------------------------------------------------- branches
function BranchesTab() {
  const { t } = useLang();
  const { items, failed, reload } = useList<Branch>(branchesApi.all);
  const [groups, setGroups] = useState<Group[]>([]);
  const [form, setForm] = useState<{ id?: string; name: string; manager: string; facilities: string } | null>(null);

  const loadGroups = useCallback(() => getGroups().then(setGroups).catch(() => undefined), []);
  useEffect(() => {
    loadGroups();
  }, [loadGroups]);

  const save = async () => {
    if (!form || !form.name.trim()) return;
    const body = { name: form.name.trim(), manager: form.manager.trim() || undefined, facilities: form.facilities.trim() || undefined };
    if (form.id) await branchesApi.update(form.id, body);
    else await branchesApi.create(body);
    setForm(null);
    reload();
  };
  const remove = async (b: Branch) => {
    await branchesApi.remove(b.id);
    await Promise.all(groups.filter((g) => g.branchId === b.id).map((g) => updateGroup(g.id, { branchId: "" })));
    reload();
    loadGroups();
  };
  const assign = async (g: Group, branchId: string) => {
    await updateGroup(g.id, { branchId });
    loadGroups();
  };

  return (
    <>
      <Card title={t("st.tab.branches")} action={<button className="st-btn" onClick={() => setForm({ name: "", manager: "", facilities: "" })}><Plus size={14} /> {t("st.branch.new")}</button>}>
        {failed && <div className="st-error">{t("board.error")}</div>}
        {items.length === 0 && !form && <p className="st-hint">{t("st.branch.none")}</p>}
        {items.map((b) => {
          const mine = groups.filter((g) => g.branchId === b.id);
          return (
            <div key={b.id} className="st-item">
              <div className="st-row">
                <b>{b.name}</b>
                <span className="st-hint">{mine.length} {t("st.stat.groups")}{b.manager ? ` · ${t("st.branch.manager")}: ${b.manager}` : ""}{b.facilities ? ` · ${b.facilities}` : ""}</span>
                {!b.manager && <span className="st-pill warn">{t("st.branch.noManager")}</span>}
                <button className="st-link" onClick={() => setForm({ id: b.id, name: b.name, manager: b.manager ?? "", facilities: b.facilities ?? "" })}>{t("wt.edit")}</button>
                <button className="st-x" onClick={() => remove(b)} aria-label={t("common.delete")}><X size={14} /></button>
              </div>
            </div>
          );
        })}
        {form && (
          <div className="st-form">
            <label className="st-field"><span>{t("st.branch.name")}</span><input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></label>
            <label className="st-field"><span>{t("st.branch.manager")}</span><input value={form.manager} onChange={(e) => setForm({ ...form, manager: e.target.value })} /></label>
            <label className="st-field wide"><span>{t("st.branch.facilities")}</span><input value={form.facilities} onChange={(e) => setForm({ ...form, facilities: e.target.value })} /></label>
            <div className="st-actions">
              <button className="st-btn primary" onClick={save}>{t("common.save")}</button>
              <button className="st-btn" onClick={() => setForm(null)}>{t("board.close")}</button>
            </div>
          </div>
        )}
      </Card>

      {items.length > 0 && (
        <Card title={t("st.branch.assign")}>
          {groups.map((g) => (
            <div key={g.id} className="st-row">
              <b>{g.name}</b>
              <select value={g.branchId && items.some((b) => b.id === g.branchId) ? g.branchId : ""} onChange={(e) => assign(g, e.target.value)}>
                <option value="">{t("st.branch.noBranch")}</option>
                {items.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
              </select>
            </div>
          ))}
          <p className="st-hint">{t("st.branch.note")}</p>
        </Card>
      )}
    </>
  );
}

// ---------------------------------------------------------------- facilities (pools with lanes)
function FacilitiesTab() {
  const { t } = useLang();
  const { items, failed, reload } = useList<Facility>(facilitiesApi.all);
  const blank = { name: "", kind: "pool" as "pool" | "other", length: "25", laneCount: "6" };
  const [form, setForm] = useState<(typeof blank & { id?: string }) | null>(null);

  const save = async () => {
    if (!form || !form.name.trim()) return;
    const body = { name: form.name.trim(), kind: form.kind, length: Number(form.length) || undefined, laneCount: Number(form.laneCount) || undefined };
    if (form.id) await facilitiesApi.update(form.id, body);
    else await facilitiesApi.create(body as Omit<Facility, "id" | "createdAt">);
    setForm(null);
    reload();
  };
  const remove = async (f: Facility) => {
    await facilitiesApi.remove(f.id);
    reload();
  };

  return (
    <Card title={t("st.tab.facilities")} action={<button className="st-btn" onClick={() => setForm(blank)}><Plus size={14} /> {t("st.fac.new")}</button>}>
      {failed && <div className="st-error">{t("board.error")}</div>}
      {items.length === 0 && !form && <p className="st-hint">{t("st.fac.none")}</p>}
      {items.map((f) => (
        <div key={f.id} className="st-item">
          <div className="st-row">
            <b>{f.name}</b>
            <span className="st-hint">
              {[f.kind === "pool" ? t("st.fac.pool") : t("st.fac.other"), f.length ? `${f.length}${t("st.fac.m")}` : "", f.laneCount ? `${f.laneCount} ${t("st.fac.lanes")}` : ""].filter(Boolean).join(" · ")}
            </span>
            <button className="st-link" onClick={() => setForm({ id: f.id, name: f.name, kind: f.kind, length: String(f.length ?? ""), laneCount: String(f.laneCount ?? "") })}>{t("wt.edit")}</button>
            <button className="st-x" onClick={() => remove(f)} aria-label={t("common.delete")}><X size={14} /></button>
          </div>
        </div>
      ))}
      {form && (
        <div className="st-form">
          <label className="st-field"><span>{t("st.fac.name")}</span><input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></label>
          <label className="st-field">
            <span>{t("st.fac.kind")}</span>
            <select value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value as "pool" | "other" })}>
              <option value="pool">{t("st.fac.pool")}</option>
              <option value="other">{t("st.fac.other")}</option>
            </select>
          </label>
          {form.kind === "pool" && (
            <label className="st-field">
              <span>{t("st.fac.length")}</span>
              <select value={form.length} onChange={(e) => setForm({ ...form, length: e.target.value })}>
                <option value="25">25 {t("st.fac.m")}</option>
                <option value="50">50 {t("st.fac.m")}</option>
              </select>
            </label>
          )}
          <label className="st-field"><span>{t("st.fac.laneCount")}</span><input type="number" min={1} max={60} value={form.laneCount} onChange={(e) => setForm({ ...form, laneCount: e.target.value })} /></label>
          <div className="st-actions">
            <button className="st-btn primary" onClick={save}>{t("common.save")}</button>
            <button className="st-btn" onClick={() => setForm(null)}>{t("board.close")}</button>
          </div>
        </div>
      )}
    </Card>
  );
}

// ---------------------------------------------------------------- test catalog
const SPORTS = ["swim", "run", "bike", "land"];

function TestsTab() {
  const { t } = useLang();
  const { items, failed, reload } = useList<TestCatalogEntry>(testCatalogApi.all);
  const [form, setForm] = useState<{ sport: string; name: string; zones: string; version: number } | null>(null);
  const sorted = [...items].sort((a, b) => a.sport.localeCompare(b.sport) || a.name.localeCompare(b.name) || b.version - a.version);

  const save = async () => {
    if (!form || !form.name.trim()) return;
    await testCatalogApi.create({ sport: form.sport, name: form.name.trim(), zones: form.zones.trim() || undefined, version: form.version, status: "active" });
    setForm(null);
    reload();
  };

  return (
    <Card title={t("st.tab.tests")} action={<button className="st-btn" onClick={() => setForm({ sport: "swim", name: "", zones: "", version: 1 })}><Plus size={14} /> {t("st.test.new")}</button>}>
      {failed && <div className="st-error">{t("board.error")}</div>}
      {sorted.length === 0 && !form && <p className="st-hint">{t("st.test.none")}</p>}
      {sorted.length > 0 && (
        <table className="st-table">
          <thead><tr><th>{t("board.sport")}</th><th>{t("st.test.name")}</th><th>{t("st.test.version")}</th><th>{t("st.test.status")}</th><th>{t("st.test.zones")}</th><th /></tr></thead>
          <tbody>
            {sorted.map((e) => (
              <tr key={e.id}>
                <td>{t(`st.sport.${e.sport}`)}</td>
                <td>{e.name}</td>
                <td>{e.version}</td>
                <td><span className={`st-pill ${e.status === "active" ? "ok" : ""}`}>{t(`st.test.${e.status}`)}</span></td>
                <td>{e.zones || "—"}</td>
                <td>{e.status === "active" && <button className="st-link" onClick={() => setForm({ sport: e.sport, name: e.name, zones: e.zones ?? "", version: e.version + 1 })}>{t("st.test.newVersion")}</button>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {form && (
        <div className="st-form">
          <label className="st-field"><span>{t("board.sport")}</span>
            <select value={form.sport} onChange={(e) => setForm({ ...form, sport: e.target.value })}>
              {SPORTS.map((s) => <option key={s} value={s}>{t(`st.sport.${s}`)}</option>)}
            </select>
          </label>
          <label className="st-field"><span>{t("st.test.name")}</span><input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></label>
          <label className="st-field"><span>{t("st.test.zones")}</span><input value={form.zones} placeholder="Z1-Z5" onChange={(e) => setForm({ ...form, zones: e.target.value })} /></label>
          <label className="st-field"><span>{t("st.test.version")}</span><input type="number" min={1} value={form.version} onChange={(e) => setForm({ ...form, version: Math.max(1, Number(e.target.value) || 1) })} /></label>
          <div className="st-actions">
            <button className="st-btn primary" onClick={save}>{t("common.save")}</button>
            <button className="st-btn" onClick={() => setForm(null)}>{t("board.close")}</button>
          </div>
        </div>
      )}
      <p className="st-hint">{t("st.test.note")}</p>
    </Card>
  );
}

// ---------------------------------------------------------------- external professionals
function ProsTab() {
  const { t } = useLang();
  const { items, failed, reload } = useList<Professional>(professionalsApi.all);
  const [athletes, setAthletes] = useState<{ id: string; name: string }[]>([]);
  const [form, setForm] = useState<{ id?: string; name: string; profession: string; specialty: string; athleteIds: Set<string> } | null>(null);

  useEffect(() => {
    getAthletes().then(setAthletes).catch(() => undefined);
  }, []);
  const nameOf = (id: string) => athletes.find((a) => a.id === id)?.name ?? "";

  const save = async () => {
    if (!form || !form.name.trim() || !form.profession.trim()) return;
    const body = { name: form.name.trim(), profession: form.profession.trim(), specialty: form.specialty.trim() || undefined, athleteIds: [...form.athleteIds] };
    if (form.id) await professionalsApi.update(form.id, body);
    else await professionalsApi.create(body);
    setForm(null);
    reload();
  };
  const toggle = (id: string) => {
    if (!form) return;
    const next = new Set(form.athleteIds);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setForm({ ...form, athleteIds: next });
  };

  return (
    <Card title={t("st.tab.pros")} action={<button className="st-btn" onClick={() => setForm({ name: "", profession: "", specialty: "", athleteIds: new Set() })}><Plus size={14} /> {t("st.pro.new")}</button>}>
      {failed && <div className="st-error">{t("board.error")}</div>}
      {items.length === 0 && !form && <p className="st-hint">{t("st.pro.none")}</p>}
      {items.map((p) => (
        <div key={p.id} className="st-item">
          <div className="st-row">
            <b>{p.name} — {p.profession}</b>
            <button className="st-link" onClick={() => setForm({ id: p.id, name: p.name, profession: p.profession, specialty: p.specialty ?? "", athleteIds: new Set(p.athleteIds) })}>{t("wt.edit")}</button>
            <button className="st-x" onClick={async () => { await professionalsApi.remove(p.id); reload(); }} aria-label={t("common.delete")}><X size={14} /></button>
          </div>
          <p className="st-hint">
            {p.specialty ? `${t("st.pro.specialty")}: ${p.specialty} · ` : ""}
            {t("st.pro.assigned")}: {p.athleteIds.length}
            {p.athleteIds.length > 0 ? ` — ${p.athleteIds.slice(0, 4).map(nameOf).filter(Boolean).join(", ")}${p.athleteIds.length > 4 ? "…" : ""}` : ""}
          </p>
        </div>
      ))}
      {form && (
        <div className="st-form">
          <label className="st-field"><span>{t("st.pro.name")}</span><input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></label>
          <label className="st-field"><span>{t("st.pro.profession")}</span><input value={form.profession} placeholder={t("st.pro.professionHint")} onChange={(e) => setForm({ ...form, profession: e.target.value })} /></label>
          <label className="st-field wide"><span>{t("st.pro.specialty")}</span><input value={form.specialty} onChange={(e) => setForm({ ...form, specialty: e.target.value })} /></label>
          <div className="st-field wide">
            <span>{t("st.pro.assigned")}</span>
            <div className="st-checks">
              {athletes.map((a) => (
                <label key={a.id} className="st-check"><input type="checkbox" checked={form.athleteIds.has(a.id)} onChange={() => toggle(a.id)} /> {a.name}</label>
              ))}
            </div>
          </div>
          <div className="st-actions">
            <button className="st-btn primary" onClick={save}>{t("common.save")}</button>
            <button className="st-btn" onClick={() => setForm(null)}>{t("board.close")}</button>
          </div>
        </div>
      )}
      <p className="st-hint">{t("st.pro.note")}</p>
    </Card>
  );
}
