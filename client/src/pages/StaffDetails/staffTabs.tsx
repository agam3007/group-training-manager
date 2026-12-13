import { Spinner } from "@/components/shared/Spinner";
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { AlertTriangle, ChevronLeft, ChevronRight, Clock, Layers, Pencil, Plus, TrendingUp, Trash2, Users, X } from "lucide-react";
import type { Group, Staff, StaffAssignment, StaffDocument, StaffSummary } from "@/shared/types";
import { rateTone } from "@/components/analytics/panels";
import { useLang } from "@/i18n/LanguageContext";
import { RESPONSIBILITY_SUGGESTIONS, activeAssignments, areaLabel, docState, formatHours, shiftMonth } from "@/components/staff/staffUtils";
import type { DocState } from "@/components/staff/staffUtils";

export type EditData = Record<string, any>;
const pad = (n: number) => String(n).padStart(2, "0");

// ------------------------------------------------------------------ helpers

function Field({
  label,
  name,
  data,
  editing,
  onChange,
  type = "text",
  options,
}: {
  label: string;
  name: string;
  data: EditData;
  editing: boolean;
  onChange: (name: string, value: any) => void;
  type?: "text" | "number" | "email" | "tel" | "date";
  options?: { value: string; label: string }[];
}) {
  const value = data[name];
  const shown = options ? options.find((o) => o.value === value)?.label : value;
  return (
    <div className="ap-row">
      <span className="ap-label">{label}</span>
      {editing ? (
        options ? (
          <select className="ap-input" value={value ?? ""} onChange={(e) => onChange(name, e.target.value)}>
            <option value="">—</option>
            {options.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        ) : (
          <input className="ap-input" type={type} value={value ?? ""} onChange={(e) => onChange(name, e.target.value)} />
        )
      ) : (
        <span className="ap-value" dir={type === "tel" || type === "email" ? "ltr" : undefined}>
          {shown || shown === 0 ? String(shown) : "—"}
        </span>
      )}
    </div>
  );
}

const dayMonth = (iso: string, locale: string) => new Date(iso).toLocaleDateString(locale, { day: "numeric", month: "numeric" });
const monthLabel = (month: string, locale: string) => {
  const [y, m] = month.split("-").map(Number);
  return new Date(y, m - 1, 1).toLocaleDateString(locale, { month: "long", year: "numeric" });
};

// ----------------------------------------------------------------- overview

export function StaffOverviewTab({ staff, summary, groups, onOpenTab }: { staff: Staff; summary: StaffSummary | null; groups: Group[]; onOpenTab: (tab: string) => void }) {
  const { t, lang } = useLang();
  const active = activeAssignments(staff);
  const totals = summary?.totals;
  const monthHours = totals ? totals.hours + totals.manualHours : null;
  const history = summary?.history ?? [];
  const max = Math.max(...history.map((h) => h.hours + h.manualHours), 1);
  const rate = summary?.attendanceRate ?? null;

  const issues = staff.documents.filter((d) => docState(d) === "expired" || docState(d) === "soon");
  const noContract = staff.employmentType !== "volunteer" && !staff.documents.some((d) => d.type === "contract");

  return (
    <>
      {(issues.length > 0 || noContract) && (
        <div className="ap-banner wide">
          <AlertTriangle size={16} />
          {noContract && t("st.alertNoContract")}
          {noContract && issues.length > 0 && " · "}
          {issues.length > 0 && t("st.docsAttention").replace("{n}", String(issues.length))}
        </div>
      )}

      <div className="gd-kpis">
        <div className="gd-kpi">
          <div className="gd-kpi-icon">
            <Clock size={20} />
          </div>
          <div>
            <div className="gd-kpi-value">{monthHours === null ? "—" : formatHours(monthHours)}</div>
            <div className="gd-kpi-label">{t("st.kpiHours")}</div>
          </div>
        </div>
        <div className="gd-kpi">
          <div className="gd-kpi-icon">
            <TrendingUp size={20} />
          </div>
          <div>
            <div className="gd-kpi-value">{totals ? totals.sessions : "—"}</div>
            <div className="gd-kpi-label">{t("st.kpiSessions")}</div>
          </div>
        </div>
        <div className="gd-kpi">
          <div className="gd-kpi-icon">
            <Users size={20} />
          </div>
          <div>
            <div className="gd-kpi-value">{new Set(active.map((a) => a.groupId)).size}</div>
            <div className="gd-kpi-label">{t("st.kpiGroups")}</div>
          </div>
        </div>
        <div className="gd-kpi">
          <div className="gd-kpi-icon">
            <Layers size={20} />
          </div>
          <div>
            <div className={`gd-kpi-value ${rateTone(rate)}`}>{rate === null ? "—" : `${Math.round(rate * 100)}%`}</div>
            <div className="gd-kpi-label">{t("st.kpiAttendance")}</div>
          </div>
        </div>
      </div>

      <div className="gd-grid">
        <div className="gd-col">
          <section className="gd-card">
            <div className="gd-card-head">
              <h3>{t("st.hoursByMonth")}</h3>
              <button className="ap-btn small" onClick={() => onOpenTab("hours")}>
                {t("st.openMonth")}
              </button>
            </div>
            {history.every((h) => h.hours + h.manualHours === 0) ? (
              <div className="gd-empty">{t("st.noHours")}</div>
            ) : (
              <div className="gd-plot">
                <div className="gd-plot-area">
                  {history.map((h) => {
                    const total = h.hours + h.manualHours;
                    const pct = Math.max((total / max) * 100, total ? 3 : 0);
                    return (
                      <div className="gd-pcol" key={h.month} title={`${formatHours(h.hours)} + ${formatHours(h.manualHours)}`}>
                        <div className={`gd-pbar${h.month === summary?.month ? " current" : ""}`} style={{ height: `${pct}%` }} />
                        <span className="gd-pval" style={{ bottom: `calc(${pct}% + 3px)` }}>
                          {total ? formatHours(total) : "—"}
                        </span>
                      </div>
                    );
                  })}
                </div>
                <div className="gd-plot-labels">
                  {history.map((h) => (
                    <span key={h.month}>{new Date(Number(h.month.slice(0, 4)), Number(h.month.slice(5)) - 1, 1).toLocaleDateString(lang, { month: "short" })}</span>
                  ))}
                </div>
              </div>
            )}
            <div className="gd-caption">
              <span className="gd-caption-note">{t("st.hoursHint")}</span>
            </div>
          </section>
        </div>

        <div className="gd-col">
          <section className="gd-card">
            <div className="gd-card-head">
              <h3>{t("st.groups")}</h3>
              <button className="ap-btn small" onClick={() => onOpenTab("assignments")}>
                {t("ap.edit")}
              </button>
            </div>
            {active.length === 0 && <div className="gd-empty">{t("st.noGroups")}</div>}
            {active.map((a) => {
              const g = groups.find((x) => x.id === a.groupId);
              return (
                <div className="ap-list-row static" key={a.id}>
                  <span className="ap-dot" style={{ background: g?.color || "#2563EB" }} />
                  <span className="grow ap-strong">{g?.name ?? t("ap.deletedGroup")}</span>
                  <span className="ap-muted">{t(`st.assign.${a.role}`)}</span>
                </div>
              );
            })}
          </section>

          <section className="gd-card">
            <h3 className="sf-h3">{t("st.responsibilities")}</h3>
            {staff.responsibilities.length === 0 ? (
              <div className="gd-empty">{t("st.noResponsibilities")}</div>
            ) : (
              <div className="sf-tags">
                {staff.responsibilities.map((r) => (
                  <span className="ap-pill teal" key={r}>
                    {areaLabel(t, r)}
                  </span>
                ))}
              </div>
            )}
          </section>
        </div>
      </div>
    </>
  );
}

// ------------------------------------------------------------------ details

export function StaffDetailsTab({ data, editing, onChange }: { data: EditData; editing: boolean; onChange: (n: string, v: any) => void }) {
  const { t } = useLang();
  const f = { data, editing, onChange };
  return (
    <div className="ap-grid">
      <section className="ap-card">
        <h3>{t("ap.personal")}</h3>
        <Field label={t("st.role")} name="role" options={["coach", "instructor", "assistant", "professional", "admin"].map((r) => ({ value: r, label: t(`st.role.${r}`) }))} {...f} />
        <Field label={t("ap.phone")} name="phone" type="tel" {...f} />
        <Field label={t("ap.email")} name="email" type="email" {...f} />
        <Field label={t("ap.birthDate")} name="birthDate" type="date" {...f} />
        <Field label={t("st.startDate")} name="startDate" type="date" {...f} />
        <Field label={t("st.employmentType")} name="employmentType" options={["employee", "freelance", "volunteer"].map((r) => ({ value: r, label: t(`st.employment.${r}`) }))} {...f} />
        <Field label={t("st.hourlyRate")} name="hourlyRate" type="number" {...f} />
        {editing && (
          <div className="ap-row">
            <span className="ap-label">{t("st.status")}</span>
            <label className="ap-switch">
              <input type="checkbox" checked={data.active !== false} onChange={(e) => onChange("active", e.target.checked)} />
              {t("st.active")}
            </label>
          </div>
        )}
      </section>

      <div className="ap-stack">
        <section className="ap-card">
          <h3>{t("ap.emergency")}</h3>
          <Field label={t("ap.emergencyName")} name="emergencyName" {...f} />
          <Field label={t("ap.emergencyPhone")} name="emergencyPhone" type="tel" {...f} />
        </section>
        <section className="ap-card">
          <h3>{t("gm.notes")}</h3>
          <Field label={t("gm.notes")} name="notes" {...f} />
        </section>
      </div>
    </div>
  );
}

// -------------------------------------------------------------- assignments

export function AssignmentsTab({
  staff,
  groups,
  onAdd,
  onEnd,
  onAddArea,
  onRemoveArea,
}: {
  staff: Staff;
  groups: Group[];
  onAdd: () => void;
  onEnd: (id: string) => void;
  onAddArea: (area: string) => void;
  onRemoveArea: (area: string) => void;
}) {
  const { t, lang } = useLang();
  const [area, setArea] = useState("");
  const date = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString(lang) : "—");

  const sessionsText = (a: StaffAssignment, g?: Group) => {
    if (!a.slots) return t("st.allSessions");
    return a.slots
      .map((i) => g?.schedule[i])
      .filter(Boolean)
      .map((s) => `${t(`day.short.${s!.day}`)} ${pad(s!.start.hour)}:${pad(s!.start.min)}`)
      .join(" · ");
  };

  const sorted = [...staff.assignments].sort((x, y) => Number(!!x.to) - Number(!!y.to) || y.from.localeCompare(x.from));
  const suggestions = RESPONSIBILITY_SUGGESTIONS.filter((k) => !staff.responsibilities.includes(k));

  const addArea = (value: string) => {
    const v = value.trim();
    if (v && !staff.responsibilities.includes(v)) onAddArea(v);
    setArea("");
  };

  return (
    <div className="ap-stack">
      <section className="ap-card">
        <div className="ap-card-head">
          <h3>{t("st.assignments")}</h3>
          <button className="ap-btn" onClick={onAdd}>
            <Plus size={16} />
            {t("st.addAssignment")}
          </button>
        </div>

        {sorted.length === 0 ? (
          <div className="ap-empty">{t("st.noGroups")}</div>
        ) : (
          <table className="ap-table">
            <thead>
              <tr>
                <th>{t("st.group")}</th>
                <th>{t("st.assignmentRole")}</th>
                <th>{t("st.whichSessions")}</th>
                <th>{t("ap.colFrom")}</th>
                <th>{t("ap.colTo")}</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {sorted.map((a) => {
                const g = groups.find((x) => x.id === a.groupId);
                return (
                  <tr key={a.id} className={a.to ? "ended" : ""}>
                    <td>{g ? <Link to={`/groups/${g.id}`} className="ap-link">{g.name}</Link> : <span className="ap-muted">{t("ap.deletedGroup")}</span>}</td>
                    <td>{t(`st.assign.${a.role}`)}</td>
                    <td>{sessionsText(a, g)}</td>
                    <td>{date(a.from)}</td>
                    <td>{date(a.to)}</td>
                    <td>
                      {!a.to && (
                        <button className="ap-btn small" onClick={() => onEnd(a.id)}>
                          {t("st.endAssignment")}
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
        <div className="ap-hint">{t("st.assignmentsHint")}</div>
      </section>

      <section className="ap-card">
        <h3>{t("st.responsibilities")}</h3>
        <div className="sf-tags">
          {staff.responsibilities.length === 0 && <span className="ap-muted">{t("st.noResponsibilities")}</span>}
          {staff.responsibilities.map((r) => (
            <span className="ap-pill teal sf-removable" key={r}>
              {areaLabel(t, r)}
              <button onClick={() => onRemoveArea(r)} aria-label={t("ap.delete")}>
                <X size={12} />
              </button>
            </span>
          ))}
        </div>

        <div className="ap-add-group">
          <input className="ap-input" value={area} placeholder={t("st.addAreaHint")} onChange={(e) => setArea(e.target.value)} onKeyDown={(e) => e.key === "Enter" && addArea(area)} />
          <button className="ap-btn primary" onClick={() => addArea(area)} disabled={!area.trim()}>
            <Plus size={16} />
            {t("st.addArea")}
          </button>
        </div>

        {suggestions.length > 0 && (
          <div className="sf-suggest">
            <span className="ap-muted">{t("st.suggested")}</span>
            {suggestions.map((k) => (
              <button key={k} className="sf-chip" onClick={() => addArea(k)}>
                + {areaLabel(t, k)}
              </button>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

// -------------------------------------------------------------------- hours

export function HoursTab({
  summary,
  month,
  groups,
  loading,
  onMonth,
  onAddManual,
  onDeleteManual,
  onSaveNote,
}: {
  summary: StaffSummary | null;
  month: string;
  groups: Group[];
  loading: boolean;
  onMonth: (m: string) => void;
  onAddManual: () => void;
  onDeleteManual: (id: string) => void;
  onSaveNote: (note: string) => Promise<void>;
}) {
  const { t, lang } = useLang();
  const [note, setNote] = useState("");
  const [savedNote, setSavedNote] = useState("");
  const [saving, setSaving] = useState(false);

  // a different month (or a reload) brings its own saved note
  useEffect(() => {
    setNote(summary?.note ?? "");
    setSavedNote(summary?.note ?? "");
  }, [summary?.month, summary?.note]);

  const groupName = (id: string) => groups.find((g) => g.id === id)?.name ?? t("ap.deletedGroup");
  const totals = summary?.totals;
  const total = totals ? totals.hours + totals.manualHours : 0;
  const rate = summary?.attendanceRate ?? null;

  const saveNote = async () => {
    setSaving(true);
    try {
      await onSaveNote(note);
      setSavedNote(note);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="ap-stack">
      <div className="sf-monthbar">
        <button className="ap-icon-btn" onClick={() => onMonth(shiftMonth(month, -1))} aria-label={t("st.prevMonth")}>
          <ChevronRight size={18} />
        </button>
        <b>{monthLabel(month, lang)}</b>
        <button className="ap-icon-btn" onClick={() => onMonth(shiftMonth(month, 1))} aria-label={t("st.nextMonth")}>
          <ChevronLeft size={18} />
        </button>
      </div>

      <div className="ap-kpis four">
        <div>
          <b>{formatHours(total)}</b>
          <span>{t("st.totalHours")}</span>
        </div>
        <div>
          <b>{totals ? formatHours(totals.hours) : "—"}</b>
          <span>{t("st.sessionHours")}</span>
        </div>
        <div>
          <b>{totals ? formatHours(totals.manualHours) : "—"}</b>
          <span>{t("st.manualHoursLabel")}</span>
        </div>
        <div>
          <b className={rate === null ? "" : rate >= 0.8 ? "ok" : rate >= 0.6 ? "warn" : "bad"}>{rate === null ? "—" : `${Math.round(rate * 100)}%`}</b>
          <span>{t("st.kpiAttendance")}</span>
        </div>
      </div>

      <div className="ap-grid">
        <section className="ap-card">
          <h3>{t("st.sessionsTitle")}</h3>
          {loading ? (
            <div className="ap-empty"><Spinner label={t("common.loading")} /></div>
          ) : !summary || summary.sessions.length === 0 ? (
            <div className="ap-empty">{t("st.noSessions")}</div>
          ) : (
            <table className="ap-table">
              <thead>
                <tr>
                  <th>{t("ap.date")}</th>
                  <th>{t("st.group")}</th>
                  <th>{t("st.hoursLabel")}</th>
                  <th>{t("ap.attendance")}</th>
                </tr>
              </thead>
              <tbody>
                {summary.sessions.map((s) => (
                  <tr key={s.eventId}>
                    <td>{dayMonth(s.date, lang)}</td>
                    <td>{groupName(s.groupId)}</td>
                    <td>{formatHours(s.hours)}</td>
                    <td>{s.attendanceRate === null ? "—" : `${Math.round(s.attendanceRate * 100)}%`}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          <div className="ap-hint">{t("st.sessionsHint")}</div>
        </section>

        <div className="ap-stack">
          <section className="ap-card">
            <h3>{t("st.byGroup")}</h3>
            {!summary || summary.byGroup.length === 0 ? (
              <div className="ap-empty">{t("st.noSessions")}</div>
            ) : (
              summary.byGroup.map((g) => (
                <div className="ap-list-row static" key={g.groupId}>
                  <span className="grow ap-strong">{groupName(g.groupId)}</span>
                  <span className="ap-muted">
                    {g.sessions} {t("st.sessionsShort")}
                  </span>
                  <span className="ap-pill ok">{formatHours(g.hours)}</span>
                </div>
              ))
            )}
          </section>

          <section className="ap-card">
            <div className="ap-card-head">
              <h3>{t("st.manualHoursTitle")}</h3>
              <button className="ap-icon-btn accent" onClick={onAddManual} title={t("st.addManualHours")} aria-label={t("st.addManualHours")}>
                <Plus size={18} />
              </button>
            </div>
            {!summary || summary.manual.length === 0 ? (
              <div className="ap-empty">{t("st.noManual")}</div>
            ) : (
              summary.manual.map((m) => (
                <div className="ap-list-row static" key={m.id}>
                  <span className="ap-muted">{dayMonth(m.date, lang)}</span>
                  <span className="grow">{m.note || "—"}</span>
                  <span className="ap-pill">{formatHours(m.hours)}</span>
                  <button className="ap-icon-btn" onClick={() => onDeleteManual(m.id)} aria-label={t("ap.delete")} title={t("ap.delete")}>
                    <Trash2 size={15} />
                  </button>
                </div>
              ))
            )}
          </section>
        </div>
      </div>

      <section className="ap-card">
        <div className="ap-card-head">
          <h3>{t("st.monthSummary")}</h3>
          <button className="ap-btn primary" onClick={saveNote} disabled={saving || note === savedNote}>
            {t("poolside.save")}
          </button>
        </div>
        <textarea className="ap-input sf-note" rows={4} value={note} onChange={(e) => setNote(e.target.value)} placeholder={t("st.monthSummaryHint")} />
        <div className="ap-hint">{t("st.monthSummaryNote")}</div>
      </section>
    </div>
  );
}

// ---------------------------------------------------------------- documents

const tone: Record<DocState, string> = { valid: "ok", soon: "warn", expired: "bad", missing: "warn" };

export function StaffDocumentsTab({ staff, onEdit, onDelete }: { staff: Staff; onEdit: (d: Partial<StaffDocument>) => void; onDelete: (id: string) => void }) {
  const { t, lang } = useLang();
  const date = (iso?: string) => (iso ? new Date(iso).toLocaleDateString(lang) : "—");

  const row = (type: StaffDocument["type"], doc?: StaffDocument) => {
    const state = docState(doc);
    return (
      <div className="ap-list-row static" key={doc?.id ?? type}>
        <div className="grow">
          <div className="ap-strong">
            {t(`st.doc.${type}`)}
            {doc?.title ? ` — ${doc.title}` : ""}
          </div>
          <div className="ap-muted">
            {doc
              ? [doc.signedAt && `${t("ap.docSigned")} ${date(doc.signedAt)}`, doc.expiresAt && `${t("ap.docExpires")} ${date(doc.expiresAt)}`, doc.note].filter(Boolean).join(" · ")
              : t("ap.docMissingText")}
          </div>
        </div>
        <span className={`ap-pill ${tone[state]}`}>{t(`ap.docStatus.${state}`)}</span>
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

  // the newest contract is the one in force; every other document is listed as it is
  const contract = staff.documents.filter((d) => d.type === "contract").sort((a, b) => (b.signedAt ?? "").localeCompare(a.signedAt ?? ""))[0];
  const rest = staff.documents.filter((d) => d !== contract);

  return (
    <section className="ap-card">
      <div className="ap-card-head">
        <h3>{t("st.docs")}</h3>
        <button className="ap-btn" onClick={() => onEdit({})}>
          <Plus size={16} />
          {t("ap.addDoc")}
        </button>
      </div>

      {staff.employmentType === "volunteer" && !contract ? null : row("contract", contract)}
      {rest.map((d) => row(d.type, d))}

      <div className="ap-hint">{t("ap.docNoFiles")}</div>
    </section>
  );
}
