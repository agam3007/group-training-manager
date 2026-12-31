import { useState } from "react";
import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { AlertTriangle, ArrowLeftRight, Check, Pencil, Plus, Target, Trash2, UserMinus, X } from "lucide-react";
import type { Athlete, AthleteDocument, AthleteDocumentType, AthleteMeasurement, AthleteMembership, Group, Test } from "@/shared/types";
import { NotesPanel } from "@/components/shared";
import { ProgressChart, ZonesTable } from "@/components/athletes";
import { formatResult, lowerIsBetter } from "@/shared/types";
import { useLang } from "@/i18n/LanguageContext";
import { athleteAge } from "@/components/athletes/athleteCard/AthleteCard";
import AttendDaysPicker from "@/components/groups/AttendDays/AttendDaysPicker";
import { daysOf, groupDays } from "@/components/groups/AttendDays/attendDays";

export type EditData = Record<string, any>;

const DAY_MS = 86_400_000;

const secondsToTime = (sec: number) => {
  const m = Math.floor(sec / 60);
  const s = Math.round(sec % 60);
  return `${m}:${s.toString().padStart(2, "0")}`;
};

/** Israeli season label: September starts a new one (Sep 2026 -> "26/27"). */
export const seasonOf = (iso: string) => {
  const d = new Date(iso);
  const y = d.getMonth() >= 8 ? d.getFullYear() : d.getFullYear() - 1;
  return `${String(y).slice(-2)}/${String(y + 1).slice(-2)}`;
};

// ------------------------------------------------------------------- field

function Field({
  label,
  name,
  data,
  editing,
  onChange,
  type = "text",
}: {
  label: string;
  name: string;
  data: EditData;
  editing: boolean;
  onChange: (name: string, value: any) => void;
  type?: "text" | "number" | "email" | "tel" | "date" | "textarea";
}) {
  const value = data[name];
  return (
    <div className="ap-row">
      <span className="ap-label">{label}</span>
      {editing && type === "textarea" ? (
        <textarea className="ap-input" rows={3} value={value ?? ""} onChange={(e) => onChange(name, e.target.value)} />
      ) : editing ? (
        <input className="ap-input" type={type} value={value ?? ""} onChange={(e) => onChange(name, e.target.value)} />
      ) : (
        <span className="ap-value" dir={type === "tel" || type === "email" ? "ltr" : undefined}>
          {value || value === 0 ? String(value) : "—"}
        </span>
      )}
    </div>
  );
}

/** Edit state shared by the cards: one card at a time is open for editing. */
export interface CardEdit {
  editing: string | null; // key of the card being edited
  saving: boolean;
  saveError: boolean;
  onEdit: (card: string) => void;
  onSave: () => void;
  onCancel: () => void;
}

interface EditProps {
  data: EditData;
  onChange: (name: string, value: any) => void;
  edit: CardEdit;
}

/**
 * Card header icons: a pencil; while this card is edited, save (✓) and cancel (✕) instead.
 * Hidden on the other cards while one is being edited.
 */
function EditIcons({ card, edit }: { card: string; edit: CardEdit }) {
  const { t } = useLang();
  if (edit.editing === card) {
    return (
      <>
        {edit.saveError && <span className="ap-error">{t("poolside.saveFailed")}</span>}
        <button className="ap-icon-btn" onClick={edit.onCancel} disabled={edit.saving} title={t("groups.cancel")} aria-label={t("groups.cancel")}>
          <X size={16} />
        </button>
        <button className="ap-icon-btn accent" onClick={edit.onSave} disabled={edit.saving} title={t("poolside.save")} aria-label={t("poolside.save")}>
          <Check size={16} />
        </button>
      </>
    );
  }
  if (edit.editing) return null;
  return (
    <button className="ap-icon-btn" onClick={() => edit.onEdit(card)} title={t("ap.edit")} aria-label={t("ap.edit")}>
      <Pencil size={15} />
    </button>
  );
}

/** Card header: title, then anything extra and the pencil on the far side. */
function CardHead({ title, card, edit, children }: { title: string; card: string; edit: CardEdit; children?: ReactNode }) {
  return (
    <div className="ap-card-head">
      <h3>{title}</h3>
      <div className="ap-card-head-side">
        {children}
        <EditIcons card={card} edit={edit} />
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ details

export function DetailsTab({ data, onChange, edit }: EditProps) {
  const { t } = useLang();
  const f = (card: string) => ({ data, editing: edit.editing === card, onChange });
  return (
    <div className="ap-grid">
      <div className="ap-stack">
        <section className="ap-card">
          <CardHead title={t("ap.personal")} card="personal" edit={edit} />
          {edit.editing === "personal" && <Field label={t("ap.fullName")} name="name" {...f("personal")} />}
          <Field label={t("ap.birthDate")} name="birthDate" type="date" {...f("personal")} />
          {athleteAge(data) !== null && (
            <div className="ap-row">
              <span className="ap-label">{t("ap.age")}</span>
              <span className="ap-value">{athleteAge(data)}</span>
            </div>
          )}
          <Field label={t("ap.level")} name="level" {...f("personal")} />
          <Field label={t("ap.experience")} name="experience" type="number" {...f("personal")} />
          <Field label={t("ap.focus")} name="focus" {...f("personal")} />
          <Field label={t("ap.phone")} name="phone" type="tel" {...f("personal")} />
          <Field label={t("ap.email")} name="email" type="email" {...f("personal")} />
        </section>
      </div>

      <div className="ap-stack">
        <section className="ap-card">
          <CardHead title={t("ap.guardian")} card="guardian" edit={edit} />
          <Field label={t("ap.guardianName")} name="guardianName" {...f("guardian")} />
          <Field label={t("ap.guardianRelation")} name="guardianRelation" {...f("guardian")} />
          <Field label={t("ap.guardianPhone")} name="guardianPhone" type="tel" {...f("guardian")} />
          <Field label={t("ap.guardianEmail")} name="guardianEmail" type="email" {...f("guardian")} />
          <Field label={t("ap.parentPhone")} name="parentPhone" type="tel" {...f("guardian")} />
          <div className="ap-hint">{t("ap.guardianHint")}</div>
        </section>

        <section className="ap-card">
          <CardHead title={t("ap.emergency")} card="emergency" edit={edit} />
          <Field label={t("ap.emergencyName")} name="emergencyName" {...f("emergency")} />
          <Field label={t("ap.emergencyPhone")} name="emergencyPhone" type="tel" {...f("emergency")} />
          <Field label={t("ap.emergencyEmail")} name="emergencyEmail" type="email" {...f("emergency")} />
        </section>
      </div>
    </div>
  );
}

// ----------------------------------------------------------------- groups

const statusKey = (m: AthleteMembership) =>
  !m.leftAt ? "active" : m.endReason === "transfer" || m.endReason === "removed" || m.endReason === "independent" ? m.endReason : "other";

/** Local YYYY-MM-DD for a date input. */
const toInputDate = (iso: string) => {
  const d = new Date(iso);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

/** A membership start date that can be corrected in place (pencil → date input → save). */
function StartDateEdit({
  membership,
  label,
  onSave,
}: {
  membership: AthleteMembership;
  label: (formatted: string) => string;
  onSave: (id: string, date: string) => Promise<void>;
}) {
  const { t, lang } = useLang();
  const [value, setValue] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  if (value === null) {
    return (
      <span className="ap-muted ap-date-edit">
        {label(new Date(membership.joinedAt).toLocaleDateString(lang))}
        <button className="ap-icon-btn small" onClick={() => setValue(toInputDate(membership.joinedAt))} title={t("ap.editStart")} aria-label={t("ap.editStart")}>
          <Pencil size={13} />
        </button>
      </span>
    );
  }

  const save = async () => {
    if (!value) return;
    setSaving(true);
    setError("");
    try {
      await onSave(membership.id, value);
      setValue(null);
    } catch (err) {
      const code = err instanceof Error ? err.message : "";
      setError(code === "after_end" ? t("ap.startAfterEnd") : code === "overlap" ? t("ap.startOverlap") : t("ap.startSaveFailed"));
    } finally {
      setSaving(false);
    }
  };

  return (
    <span className="ap-date-edit">
      <input
        className="ap-input small"
        type="date"
        value={value}
        max={membership.leftAt ? toInputDate(membership.leftAt) : undefined}
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") save();
          if (e.key === "Escape") setValue(null);
        }}
        autoFocus
      />
      <button className="ap-icon-btn small accent" onClick={save} disabled={!value || saving} title={t("common.save")} aria-label={t("common.save")}>
        <Check size={14} />
      </button>
      <button className="ap-icon-btn small" onClick={() => { setValue(null); setError(""); }} title={t("groups.cancel")} aria-label={t("groups.cancel")}>
        <X size={14} />
      </button>
      {error && <span className="ap-date-error">{error}</span>}
    </span>
  );
}

export function MembershipTab({
  groups,
  allGroups,
  history,
  onLeave,
  onJoin,
  onTransfer,
  onChangeStart,
  athleteId,
  onDays,
}: {
  groups: Group[];
  allGroups: Group[];
  athleteId: string;
  /** the days the athlete comes to a group (undefined = every session) */
  onDays: (group: Group, days: number[] | undefined) => void;
  history: AthleteMembership[];
  onLeave: (groupId: string) => void;
  onJoin: (groupId: string) => void;
  onTransfer: () => void;
  onChangeStart: (membershipId: string, date: string) => Promise<void>;
}) {
  const { t, lang } = useLang();
  const [pick, setPick] = useState("");
  const date = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString(lang) : "—");
  const byId = new Map(allGroups.map((g) => [g.id, g]));
  const joined = new Set(groups.map((g) => g.id));
  const available = allGroups.filter((g) => !joined.has(g.id));
  const activeRow = new Map(history.filter((m) => !m.leftAt).map((m) => [m.groupId, m]));

  const lastEnded = history.filter((m) => m.leftAt).sort((a, b) => (b.leftAt ?? "").localeCompare(a.leftAt ?? ""))[0];
  const independent = groups.length === 0;

  return (
    <div className="ap-stack">
      <section className="ap-card">
        <div className="ap-card-head">
          <h3>{t("ap.currentMembership")}</h3>
          <button className="ap-btn" onClick={onTransfer}>
            <ArrowLeftRight size={16} />
            {t("ap.transfer")}
          </button>
        </div>

        {independent && (
          <div className="ap-banner info">
            {t("ap.independentText")}
            {lastEnded?.leftAt ? ` ${t("ap.since").replace("{d}", date(lastEnded.leftAt))}` : ""}
          </div>
        )}

        {groups.map((g) => (
          <div className="ap-list-row" key={g.id}>
            <span className="ap-dot" style={{ background: g.color || "#2563EB" }} />
            <Link to={`/groups/${g.id}`} className="ap-link grow">
              {g.name}
            </Link>
            <span className="ap-muted">{g.coach}</span>
            <AttendDaysPicker days={daysOf(g, athleteId)} groupDays={groupDays(g)} onChange={(d) => onDays(g, d)} />
            {activeRow.get(g.id) ? (
              <StartDateEdit membership={activeRow.get(g.id)!} label={(d) => t("ap.since").replace("{d}", d)} onSave={onChangeStart} />
            ) : (
              <span className="ap-muted">{t("ap.since").replace("{d}", "—")}</span>
            )}
            <button className="ap-icon-btn" onClick={() => onLeave(g.id)} title={t("ap.leaveGroup")} aria-label={t("ap.leaveGroup")}>
              <UserMinus size={16} />
            </button>
          </div>
        ))}

        {available.length > 0 && (
          <div className="ap-add-group">
            <select className="ap-input" value={pick} onChange={(e) => setPick(e.target.value)}>
              <option value="">{t("ap.pickGroup")}</option>
              {available.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.name}
                </option>
              ))}
            </select>
            <button
              className="ap-btn primary"
              disabled={!pick}
              onClick={() => {
                onJoin(pick);
                setPick("");
              }}
            >
              <Plus size={16} />
              {t("ap.addToGroup")}
            </button>
          </div>
        )}
      </section>

      <section className="ap-card">
        <h3>{t("ap.history")}</h3>
        {history.length === 0 ? (
          <div className="ap-empty">{t("ap.noHistory")}</div>
        ) : (
          <table className="ap-table">
            <thead>
              <tr>
                <th>{t("ap.colSeason")}</th>
                <th>{t("ap.colGroup")}</th>
                <th>{t("ap.colFrom")}</th>
                <th>{t("ap.colTo")}</th>
                <th>{t("ap.colStatus")}</th>
              </tr>
            </thead>
            <tbody>
              {independent && lastEnded?.leftAt && (
                <tr>
                  <td>{seasonOf(lastEnded.leftAt)}</td>
                  <td>
                    <b>{t("ap.independent")}</b>
                  </td>
                  <td>{date(lastEnded.leftAt)}</td>
                  <td>—</td>
                  <td>
                    <span className="ap-pill ok">{t("ap.status.active")}</span>
                  </td>
                </tr>
              )}
              {history.map((m) => {
                const key = statusKey(m);
                const g = byId.get(m.groupId);
                return (
                  <tr key={m.id}>
                    <td>{seasonOf(m.joinedAt)}</td>
                    <td>{g ? <Link to={`/groups/${g.id}`} className="ap-link">{g.name}</Link> : <span className="ap-muted">{t("ap.deletedGroup")}</span>}</td>
                    <td>
                      <StartDateEdit membership={m} label={(d) => d} onSave={onChangeStart} />
                    </td>
                    <td>{date(m.leftAt)}</td>
                    <td>
                      <span className={`ap-pill ${key === "active" ? "ok" : ""}`}>
                        {key === "other" ? `${t("ap.status.ended")} · ${m.endReason}` : t(`ap.status.${key}`)}
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
        <div className="ap-hint">{t("ap.historyHint")}</div>
      </section>
    </div>
  );
}

// -------------------------------------------------------------------- zones

type Sport = "swim" | "run" | "bike";

export function ZonesTab({ athlete, onAddTest }: { athlete: Athlete; onAddTest: () => void }) {
  const { t, lang } = useLang();
  const [sport, setSport] = useState<Sport>("swim");

  const latest = [...(athlete.tests ?? [])]
    .filter((x) => x.sport === sport)
    .sort((a, b) => (b.date ?? "").localeCompare(a.date ?? ""))[0];
  const hasZones = !!(athlete.zones as Record<string, unknown> | undefined)?.[sport];

  return (
    <section className="ap-card">
      <div className="ap-card-head wrap">
        <h3>{t("ap.zones")}</h3>
        <div className="ap-head-tools">
          <div className="ap-seg">
            {(["swim", "run", "bike"] as Sport[]).map((s) => (
              <button key={s} className={s === sport ? "on" : ""} onClick={() => setSport(s)}>
                {t(`group.sport.${s}`)}
              </button>
            ))}
          </div>
          <button className="ap-btn" onClick={onAddTest}>
            <Plus size={16} />
            {t("ap.calculator")}
          </button>
        </div>
      </div>

      {hasZones ? (
        <>
          <ZonesTable zones={athlete.zones} sport={sport} />
          {latest && (
            <div className="ap-source">
              <span>{t("ap.zonesSource")}</span>
              <b>
                {latest.protocolName && latest.protocolName !== latest.type ? `${latest.protocolName} · ` : ""}
                {latest.type} · <bdi dir="ltr">{latest.metric ? formatResult(latest.metric, latest.value, sport, { km: t("tp.km"), m: t("st.fac.m") }) : sport === "bike" ? `${latest.value}w` : secondsToTime(latest.value)}</bdi>
              </b>
              <span>{latest.date ? new Date(latest.date).toLocaleDateString(lang) : ""}</span>
            </div>
          )}
        </>
      ) : (
        <div className="ap-empty">{t("ap.zonesEmpty")}</div>
      )}
      <div className="ap-hint">{t("ap.zonesHint")}</div>
    </section>
  );
}

// ------------------------------------------------------------------ results

const daysLeft = (date?: string | null) => (date ? Math.ceil((new Date(date).getTime() - Date.now()) / DAY_MS) : null);

function goalProgress(goal: any, tests: Test[] | undefined) {
  if (!goal.target || !tests?.length) return 0;
  const relevant = tests.filter((x) => x.type === goal.raceName);
  if (!relevant.length) return 0;
  const bike = relevant[0].sport === "bike";
  const best = bike ? Math.max(...relevant.map((x) => x.value)) : Math.min(...relevant.map((x) => x.value));
  const target = Number(goal.target);
  return target ? Math.min(100, Math.round((best / target) * 100)) : 0;
}

export function ResultsTab({
  athlete,
  onAddTest,
  onAddGoal,
  onGoalAction,
}: {
  athlete: Athlete;
  onAddTest: () => void;
  onAddGoal: () => void;
  onGoalAction: (goal: any) => void;
}) {
  const { t, lang } = useLang();
  const [openPB, setOpenPB] = useState<string | null>(null);

  const types = [...new Set((athlete.tests ?? []).map((x) => x.type))];
  const goals = athlete.goals ?? [];

  return (
    <div className="ap-grid">
      <div className="ap-stack">
        <section className="ap-card">
          <div className="ap-card-head">
            <h3>{t("ap.tests")}</h3>
            <button className="ap-icon-btn accent" onClick={onAddTest} title={t("ap.addTest")} aria-label={t("ap.addTest")}>
              <Plus size={18} />
            </button>
          </div>

          {types.length === 0 && <div className="ap-empty">{t("ap.testsEmpty")}</div>}
          {types.map((type) => {
            const results = (athlete.tests ?? []).filter((x) => x.type === type);
            const sport = results[0].sport;
            const metric = results[0].metric;
            // a protocol result says what it measures: a time / pace is best low, watts / beats best high
            const low = metric ? lowerIsBetter(metric) : sport !== "bike";
            const best = low ? Math.min(...results.map((x) => x.value)) : Math.max(...results.map((x) => x.value));
            const latest = [...results].sort((a, b) => (b.date ?? "").localeCompare(a.date ?? ""))[0];
            return (
              <div key={type}>
                <button className="ap-list-row clickable" onClick={() => setOpenPB(openPB === type ? null : type)}>
                  <span className="grow ap-strong">
                    {type} <span className="ap-muted">· {t(`group.sport.${sport}`)}</span>
                  </span>
                  <span className="ap-muted">
                    {t("ap.latest")} {latest.date ? new Date(latest.date).toLocaleDateString(lang) : "—"}
                  </span>
                  <span className="ap-pill ok">
                    {t("ap.pb")} <bdi dir="ltr">{metric ? formatResult(metric, best, sport, { km: t("tp.km"), m: t("st.fac.m") }) : sport === "bike" ? `${best}w` : secondsToTime(best)}</bdi>
                  </span>
                </button>
                {openPB === type && <ProgressChart tests={results} sport={sport} />}
              </div>
            );
          })}
        </section>

        <NotesPanel targetType="ATHLETE" targetId={athlete.id} collapsible={false} />
      </div>

      <section className="ap-card">
        <div className="ap-card-head">
          <h3>{t("ap.goals")}</h3>
          <button className="ap-icon-btn accent" onClick={onAddGoal} title={t("ap.addGoal")} aria-label={t("ap.addGoal")}>
            <Plus size={18} />
          </button>
        </div>

        {goals.length === 0 && <div className="ap-empty">{t("ap.goalsEmpty")}</div>}
        {goals.map((g: any) => {
          const left = daysLeft(g.date);
          const progress = goalProgress(g, athlete.tests);
          const past = left !== null && left < 0;
          return (
            <div className="ap-goal" key={g.id}>
              <div className="ap-goal-main">
                <div className="ap-strong">{g.priority ? `${g.priority} · ` : ""}{g.title}</div>
                <div className="ap-muted">
                  {[g.type === "race" ? g.raceName : null, g.location, g.date && new Date(g.date).toLocaleDateString(lang)].filter(Boolean).join(" · ")}
                </div>
                {g.target && (
                  <div className="ap-muted">
                    <Target size={12} /> {g.target}
                  </div>
                )}
                {g.date && g.target && progress > 0 && (
                  <div className="ap-bar">
                    <div style={{ width: `${progress}%` }} />
                  </div>
                )}
              </div>
              <div className="ap-goal-side">
                {left !== null && <span className={`ap-pill ${past ? "none" : left <= 14 ? "warn" : "ok"}`}>{past ? t("gd.passed") : t("gd.inDays").replace("{n}", String(left))}</span>}
                {g.date && (
                  <button className="ap-btn small" onClick={() => onGoalAction(g)}>
                    {past ? t("ap.review") : t("ap.plan")}
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </section>
    </div>
  );
}

// ------------------------------------------------------------------ metrics

const MEASURE_W = 520;
const MEASURE_H = 130;
const PAD = 22;

function MeasurementChart({ points, unit, mirrored }: { points: { date: string; value: number }[]; unit: string; mirrored: boolean }) {
  if (points.length < 2) return null;
  const ys = points.map((p) => p.value);
  const lo = Math.min(...ys);
  const hi = Math.max(...ys);
  const pad = (hi - lo || hi * 0.05 || 1) * 0.3;
  const x = (i: number) => {
    const f = i / (points.length - 1);
    return PAD + (mirrored ? 1 - f : f) * (MEASURE_W - PAD * 2);
  };
  const y = (v: number) => PAD + (1 - (v - (lo - pad)) / (hi + pad - (lo - pad))) * (MEASURE_H - PAD * 2);

  return (
    <svg className="gd-line" viewBox={`0 0 ${MEASURE_W} ${MEASURE_H}`} role="img">
      <polyline className="path" points={points.map((p, i) => `${x(i)},${y(p.value)}`).join(" ")} />
      {points.map((p, i) => (
        <g key={p.date + i}>
          <circle className={i === points.length - 1 ? "pt last" : "pt"} cx={x(i)} cy={y(p.value)} r={i === points.length - 1 ? 5 : 3.5} />
          {(i === 0 || i === points.length - 1) && (
            <text className="val" x={x(i)} y={y(p.value) - 10} textAnchor="middle">
              {p.value}
              {unit}
            </text>
          )}
        </g>
      ))}
    </svg>
  );
}

export function MetricsTab({
  data,
  edit,
  onChange,
  measurements,
  onAddMeasurement,
  onDeleteMeasurement,
}: EditProps & {
  measurements: AthleteMeasurement[];
  onAddMeasurement: () => void;
  onDeleteMeasurement: (id: string) => void;
}) {
  const { t, lang } = useLang();
  const f = { data, editing: edit.editing === "heart", onChange };

  const sorted = [...measurements].sort((a, b) => a.date.localeCompare(b.date));
  const withH = sorted.filter((m) => m.height);
  const withW = sorted.filter((m) => m.weight);
  const latestH = withH[withH.length - 1]?.height ?? (Number(data.height) || undefined);
  const latestW = withW[withW.length - 1]?.weight ?? (Number(data.weight) || undefined);
  const bmi = latestH && latestW ? latestW / (latestH / 100) ** 2 : null;

  // growth since the first height reading, with the period shown
  const growth = withH.length >= 2 ? (withH[withH.length - 1].height as number) - (withH[0].height as number) : null;
  const since = withH[0]?.date ? new Date(withH[0].date).toLocaleDateString(lang, { month: "numeric", year: "numeric" }) : "";
  const mirrored = lang === "he";

  return (
    <div className="ap-grid">
      <div className="ap-stack">
        <section className="ap-card">
          <div className="ap-card-head">
            <h3>{t("ap.body")}</h3>
            <button className="ap-btn" onClick={onAddMeasurement}>
              <Plus size={16} />
              {t("ap.addMeasurement")}
            </button>
          </div>

          <div className="ap-kpis four">
            <div>
              <b>{latestH ?? "—"}</b>
              <span>{t("ap.height")}</span>
            </div>
            <div>
              <b>{latestW ?? "—"}</b>
              <span>{t("ap.weight")}</span>
            </div>
            <div>
              <b>{bmi ? bmi.toFixed(1) : "—"}</b>
              <span>BMI</span>
            </div>
            <div>
              <b className={growth !== null && growth > 0 ? "ok" : ""} dir="ltr">
                {growth === null ? "—" : `${growth > 0 ? "+" : ""}${growth}`}
              </b>
              <span>{growth === null ? t("ap.growth") : `${t("ap.growth")} · ${t("ap.sinceDate").replace("{d}", since)}`}</span>
            </div>
          </div>

          <MeasurementChart points={withH.map((m) => ({ date: m.date, value: m.height as number }))} unit="" mirrored={mirrored} />
          {withH.length >= 2 && <div className="ap-hint">{t("ap.heightTrend")}</div>}
        </section>

        <section className="ap-card">
          <h3>{t("ap.measurements")}</h3>
          {sorted.length === 0 ? (
            <div className="ap-empty">{t("ap.measureEmpty")}</div>
          ) : (
            <table className="ap-table">
              <thead>
                <tr>
                  <th>{t("ap.date")}</th>
                  <th>{t("ap.height")}</th>
                  <th>{t("ap.weight")}</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {[...sorted].reverse().map((m) => (
                  <tr key={m.id}>
                    <td>{new Date(m.date).toLocaleDateString(lang)}</td>
                    <td>{m.height ?? "—"}</td>
                    <td>{m.weight ?? "—"}</td>
                    <td>
                      <button className="ap-icon-btn" onClick={() => onDeleteMeasurement(m.id)} aria-label={t("ap.delete")} title={t("ap.delete")}>
                        <Trash2 size={15} />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
      </div>

      <section className="ap-card">
        <CardHead title={t("ap.heart")} card="heart" edit={edit} />
        <Field label={t("ap.restingHR")} name="restingHR" type="number" {...f} />
        <Field label={t("ap.maxHR")} name="maxHR" type="number" {...f} />
      </section>
    </div>
  );
}

// ------------------------------------------------------------------- injury

export const isInjured = (d: EditData) => d.injured === true || !!d.injuries;

export function InjuryTab({ data, onChange, edit }: EditProps) {
  const { t } = useLang();
  const editing = edit.editing === "injury";
  const f = { data, editing, onChange };
  const m = { data, editing: edit.editing === "medical", onChange };
  const active = isInjured(data);

  return (
    <div className="ap-grid">
      <section className="ap-card">
        <CardHead title={t("ap.injury")} card="injury" edit={edit}>
          {editing ? (
            <label className="ap-switch">
              <input
                type="checkbox"
                checked={active}
                onChange={(e) => {
                  onChange("injured", e.target.checked);
                  if (e.target.checked && !data.injuryDate) onChange("injuryDate", new Date().toISOString().slice(0, 10));
                  if (!e.target.checked) {
                    onChange("injuryType", "");
                    onChange("injuries", "");
                    onChange("injuryDate", "");
                    onChange("injuryNotes", "");
                    onChange("injuryReturnDate", "");
                  }
                }}
              />
              {t("ap.activeInjury")}
            </label>
          ) : (
            <span className={`ap-pill ${active ? "bad" : "ok"}`}>{active ? t("ap.activeInjury") : t("ap.noInjury")}</span>
          )}
        </CardHead>

        {active && !editing && (
          <div className="ap-banner">
            <AlertTriangle size={16} />
            {data.injuryType || data.injuries || t("ap.activeInjury")}
            {data.injuryReturnDate ? ` · ${t("ap.injuryReturn")}: ${new Date(data.injuryReturnDate).toLocaleDateString()}` : ""}
          </div>
        )}

        {(active || editing) && (
          <>
            <Field label={t("ap.injuryType")} name="injuryType" {...f} />
            <Field label={t("ap.injuryDate")} name="injuryDate" type="date" {...f} />
            <Field label={t("ap.injuryReturn")} name="injuryReturnDate" type="date" {...f} />
            <Field label={t("ap.limitations")} name="limitations" {...f} />
            <Field label={t("ap.injuryNotes")} name="injuryNotes" type="textarea" {...f} />
          </>
        )}
        {!active && !editing && <div className="ap-empty">{t("ap.noInjuryText")}</div>}
      </section>

      <section className="ap-card">
        <CardHead title={t("ap.medical")} card="medical" edit={edit} />
        <Field label={t("ap.allergies")} name="allergies" {...m} />
        <Field label={t("ap.medicalNotes")} name="medicalNotes" {...m} />
        <div className="ap-hint">{t("ap.medicalHint")}</div>
      </section>
    </div>
  );
}

// ---------------------------------------------------------------- documents

const REQUIRED: AthleteDocumentType[] = ["medical", "insurance", "media", "terms"];

export type DocStatus = "valid" | "soon" | "expired" | "missing";

export function docStatus(doc: AthleteDocument | undefined): DocStatus {
  if (!doc) return "missing";
  if (!doc.expiresAt) return "valid";
  const left = (new Date(doc.expiresAt).getTime() - Date.now()) / DAY_MS;
  return left < 0 ? "expired" : left <= 30 ? "soon" : "valid";
}

/** How many required documents are missing or expired (tab badge). */
export function docProblems(docs: AthleteDocument[] | undefined) {
  return REQUIRED.filter((type) => {
    const s = docStatus(docs?.find((d) => d.type === type));
    return s === "missing" || s === "expired";
  }).length;
}

export function DocumentsTab({
  documents,
  onEdit,
  onDelete,
}: {
  documents: AthleteDocument[];
  onEdit: (doc: Partial<AthleteDocument>) => void;
  onDelete: (id: string) => void;
}) {
  const { t, lang } = useLang();
  const date = (iso?: string) => (iso ? new Date(iso).toLocaleDateString(lang) : "—");
  const tone: Record<DocStatus, string> = { valid: "ok", soon: "warn", expired: "bad", missing: "warn" };

  const row = (type: AthleteDocumentType, doc?: AthleteDocument) => {
    const status = docStatus(doc);
    return (
      <div className="ap-list-row static" key={doc?.id ?? type}>
        <div className="grow">
          <div className="ap-strong">{t(`ap.docType.${type}`)}</div>
          <div className="ap-muted">
            {doc
              ? [doc.signedAt && `${t("ap.docSigned")} ${date(doc.signedAt)}`, doc.expiresAt && `${t("ap.docExpires")} ${date(doc.expiresAt)}`, doc.note].filter(Boolean).join(" · ")
              : t("ap.docMissingText")}
          </div>
        </div>
        <span className={`ap-pill ${tone[status]}`}>{t(`ap.docStatus.${status}`)}</span>
        {doc ? (
          <>
            <button className="ap-icon-btn" onClick={() => onEdit(doc)} title={t("ap.edit")} aria-label={t("ap.edit")}>
              <Pencil size={15} />
            </button>
            <button className="ap-icon-btn" onClick={() => onDelete(doc.id)} title={t("ap.delete")} aria-label={t("ap.delete")}>
              <Trash2 size={15} />
            </button>
          </>
        ) : (
          <button className="ap-btn small" onClick={() => onEdit({ type })}>
            {t("ap.addDoc")}
          </button>
        )}
      </div>
    );
  };

  const extras = documents.filter((d) => !REQUIRED.includes(d.type));
  // the newest document of each required type is the one in force
  const inForce = (type: AthleteDocumentType) =>
    [...documents].filter((d) => d.type === type).sort((a, b) => (b.signedAt ?? "").localeCompare(a.signedAt ?? ""))[0];

  return (
    <section className="ap-card">
      <div className="ap-card-head">
        <h3>{t("ap.docs")}</h3>
        <button className="ap-btn" onClick={() => onEdit({})}>
          <Plus size={16} />
          {t("ap.addDoc")}
        </button>
      </div>

      {REQUIRED.map((type) => row(type, inForce(type)))}
      {extras.map((d) => row(d.type, d))}

      <div className="ap-hint">{t("ap.docNoFiles")}</div>
    </section>
  );
}
