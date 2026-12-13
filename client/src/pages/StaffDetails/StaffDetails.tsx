import { Spinner } from "@/components/shared/Spinner";
import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { ArrowRight, Check, Pencil, Trash2, X } from "lucide-react";
import type { Group, Staff, StaffAssignment, StaffDocument, StaffManualHours, StaffSummary } from "@/shared/types";
import { deleteStaff, getStaff, getStaffSummary, updateStaff } from "@/api/staff";
import { getGroups } from "@/api/group";
import { activeAssignments, docAlerts, monthKey } from "@/components/staff/staffUtils";
import { useLang } from "@/i18n/LanguageContext";
import { AssignmentsTab, HoursTab, StaffDetailsTab, StaffDocumentsTab, StaffOverviewTab } from "./staffTabs";
import type { EditData } from "./staffTabs";
import { AssignmentDialog, ManualHoursDialog, StaffDocumentDialog } from "./staffDialogs";
import "../AthleteDetails/AthleteDetails.css";
import "@/components/analytics/panels.css";
import "./StaffDetails.css";

type TabKey = "overview" | "details" | "assignments" | "hours" | "documents";
const TABS: TabKey[] = ["overview", "details", "assignments", "hours", "documents"];

const initials = (name: string) =>
  name
    .trim()
    .split(/\s+/)
    .map((p) => p[0])
    .join("")
    .slice(0, 2);

const today = () => new Date().toISOString().slice(0, 10);

export default function StaffDetails() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const { t } = useLang();

  const [staff, setStaff] = useState<Staff | null>(null);
  const [groups, setGroups] = useState<Group[]>([]);
  const [failed, setFailed] = useState(false);

  const [tab, setTab] = useState<TabKey>((TABS as string[]).includes(params.get("tab") ?? "") ? (params.get("tab") as TabKey) : "overview");
  const [month, setMonth] = useState(monthKey(new Date()));
  const [summary, setSummary] = useState<StaffSummary | null>(null);
  const [summaryLoading, setSummaryLoading] = useState(true);

  const [editing, setEditing] = useState(false);
  const [editData, setEditData] = useState<EditData>({});
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState(false);

  const [showAssignment, setShowAssignment] = useState(false);
  const [showManual, setShowManual] = useState(false);
  const [editingDoc, setEditingDoc] = useState<Partial<StaffDocument> | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const loadStaff = useCallback(async () => {
    if (!id) return;
    try {
      const [s, g] = await Promise.all([getStaff(id), getGroups()]);
      setStaff(s);
      setGroups(g);
    } catch (err) {
      console.error("Failed to load staff member:", err);
      setFailed(true);
    }
  }, [id]);

  const loadSummary = useCallback(async () => {
    if (!id) return;
    setSummaryLoading(true);
    try {
      setSummary(await getStaffSummary(id, month));
    } catch (err) {
      console.error("Failed to load summary:", err);
    } finally {
      setSummaryLoading(false);
    }
  }, [id, month]);

  useEffect(() => {
    loadStaff();
  }, [loadStaff]);

  useEffect(() => {
    loadSummary();
  }, [loadSummary]);

  if (failed) return <div className="ap-message">{t("st.loadFailed")}</div>;
  if (!staff) return <div className="ap-message"><Spinner label={t("common.loading")} /></div>;

  // saved straight away (assignments, hours, documents, notes are not part of the edit form)
  const patch = async (data: Partial<Staff>, refreshSummary = false) => {
    setStaff(await updateStaff(staff.id, { ...staff, ...data }));
    if (refreshSummary) await loadSummary();
  };

  const startEdit = () => {
    setEditData({ ...staff });
    setSaveError(false);
    setEditing(true);
  };
  const changeField = (name: string, value: any) => setEditData((d) => ({ ...d, [name]: value }));

  const save = async () => {
    setSaving(true);
    setSaveError(false);
    try {
      const body: EditData = { ...editData };
      if (body.hourlyRate === "" || body.hourlyRate === undefined) delete body.hourlyRate;
      if (!body.name?.trim()) body.name = staff.name;
      setStaff(await updateStaff(staff.id, body));
      setEditing(false);
    } catch (err) {
      console.error("Failed to save staff member:", err);
      setSaveError(true);
    } finally {
      setSaving(false);
    }
  };

  const addAssignment = async (a: StaffAssignment) => {
    await patch({ assignments: [...staff.assignments, a] }, true);
    setShowAssignment(false);
  };
  // ending keeps the row as history
  const endAssignment = (aid: string) => patch({ assignments: staff.assignments.map((a) => (a.id === aid ? { ...a, to: today() } : a)) }, true);

  const addManual = async (h: StaffManualHours) => {
    await patch({ manualHours: [...staff.manualHours, h] }, true);
    setShowManual(false);
  };

  const saveDocument = async (doc: StaffDocument) => {
    await patch({ documents: staff.documents.some((d) => d.id === doc.id) ? staff.documents.map((d) => (d.id === doc.id ? doc : d)) : [...staff.documents, doc] });
    setEditingDoc(null);
  };

  const remove = async () => {
    try {
      await deleteStaff(staff.id);
      navigate("/staff");
    } catch (err) {
      console.error("Failed to delete staff member:", err);
      setConfirmDelete(false);
    }
  };

  const alerts = docAlerts(staff);
  const docIssues = (alerts.missingContract ? 1 : 0) + alerts.expired + alerts.soon;
  const data = editing ? editData : staff;
  const groupNames = [...new Set(activeAssignments(staff).map((a) => groups.find((g) => g.id === a.groupId)?.name).filter(Boolean))] as string[];

  const goTab = (k: TabKey) => {
    if (editing) setEditing(false);
    // the overview always speaks about the current month
    if (k === "overview") setMonth(monthKey(new Date()));
    setTab(k);
  };

  return (
    <div className="ap-page">
      <Link to="/staff" className="ap-back">
        <ArrowRight size={16} />
        {t("nav.staff")}
      </Link>

      {/* ---------- header ---------- */}
      <header className="ap-head">
        <div className="ap-avatar">{initials(staff.name)}</div>

        <div className="ap-head-main">
          <div className="ap-name">
            {editing && tab === "details" ? (
              <input className="ap-input big" value={editData.name ?? ""} onChange={(e) => changeField("name", e.target.value)} />
            ) : (
              <h1>{staff.name}</h1>
            )}
            <span className="ap-pill teal">{t(`st.role.${staff.role}`)}</span>
            {!staff.active && <span className="ap-pill">{t("st.inactive")}</span>}
          </div>
          <div className="ap-sub">{groupNames.length > 0 ? groupNames.join(" · ") : t("st.noGroups")}</div>
        </div>

        <div className="ap-head-actions">
          {editing ? (
            <>
              {saveError && <span className="ap-error">{t("poolside.saveFailed")}</span>}
              <button className="ap-btn" onClick={() => setEditing(false)} disabled={saving}>
                <X size={16} />
                {t("groups.cancel")}
              </button>
              <button className="ap-btn primary" onClick={save} disabled={saving}>
                <Check size={16} />
                {t("poolside.save")}
              </button>
            </>
          ) : (
            <>
              {tab === "details" && (
                <button className="ap-btn" onClick={startEdit}>
                  <Pencil size={16} />
                  {t("ap.edit")}
                </button>
              )}
              <button className="ap-icon-btn danger" onClick={() => setConfirmDelete(true)} title={t("ap.delete")} aria-label={t("ap.delete")}>
                <Trash2 size={18} />
              </button>
            </>
          )}
        </div>
      </header>

      {/* ---------- tabs ---------- */}
      <nav className="ap-tabs">
        {TABS.map((k) => (
          <button key={k} className={`ap-tab${tab === k ? " on" : ""}`} onClick={() => goTab(k)}>
            {t(`st.tab.${k}`)}
            {k === "documents" && docIssues > 0 && <span className="ap-tab-badge">{docIssues}</span>}
          </button>
        ))}
      </nav>

      {tab === "overview" && <StaffOverviewTab staff={staff} summary={summary} groups={groups} onOpenTab={(k) => goTab(k as TabKey)} />}
      {tab === "details" && <StaffDetailsTab data={data} editing={editing} onChange={changeField} />}
      {tab === "assignments" && (
        <AssignmentsTab
          staff={staff}
          groups={groups}
          onAdd={() => setShowAssignment(true)}
          onEnd={endAssignment}
          onAddArea={(a) => patch({ responsibilities: [...staff.responsibilities, a] })}
          onRemoveArea={(a) => patch({ responsibilities: staff.responsibilities.filter((x) => x !== a) })}
        />
      )}
      {tab === "hours" && (
        <HoursTab
          summary={summary}
          month={month}
          groups={groups}
          loading={summaryLoading}
          onMonth={setMonth}
          onAddManual={() => setShowManual(true)}
          onDeleteManual={(mid) => patch({ manualHours: staff.manualHours.filter((m) => m.id !== mid) }, true)}
          onSaveNote={(note) => patch({ monthlyNotes: { ...staff.monthlyNotes, [month]: note } }, true)}
        />
      )}
      {tab === "documents" && <StaffDocumentsTab staff={staff} onEdit={setEditingDoc} onDelete={(did) => patch({ documents: staff.documents.filter((d) => d.id !== did) })} />}

      {/* ---------- dialogs ---------- */}
      {showAssignment && <AssignmentDialog groups={groups} onSave={addAssignment} onClose={() => setShowAssignment(false)} />}
      {showManual && <ManualHoursDialog month={month} onSave={addManual} onClose={() => setShowManual(false)} />}
      {editingDoc && <StaffDocumentDialog doc={editingDoc} onSave={saveDocument} onClose={() => setEditingDoc(null)} />}

      {confirmDelete && (
        <div className="ap-modal-bg" onClick={() => setConfirmDelete(false)}>
          <div className="ap-modal" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true">
            <h3>{t("ap.deleteTitle").replace("{name}", staff.name)}</h3>
            <p>{t("st.deleteText")}</p>
            <div className="ap-modal-actions">
              <button className="ap-btn" onClick={() => setConfirmDelete(false)}>
                {t("groups.cancel")}
              </button>
              <button className="ap-btn danger" onClick={remove}>
                {t("ap.delete")}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
