import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { ArrowRight, Calendar, Check, Pencil, Trash2, X } from "lucide-react";
import type { Athlete, AthleteAnalytics, AthleteDocument, AthleteMeasurement, AthleteMembership, Group } from "@/shared/types";
import { deleteAthlete, getAthlete, getAthleteAnalytics, updateAthlete } from "@/api/athlete";
import { createAthleteGroup, deleteAthleteGroup, getMembershipHistory, transferAthlete } from "@/api/athleteGroup";
import { getGroups } from "@/api/group";
import { AddTestModal, GoalActionModal } from "@/components/athletes";
import { GoalDialog } from "@/components/goals/GoalDialog";
import { saveGoalAthletePlan } from "@/api/goals";
import { useLang } from "@/i18n/LanguageContext";
import { OverviewTab } from "./overview";
import { DocumentsTab, DetailsTab, InjuryTab, MembershipTab, MetricsTab, ResultsTab, ZonesTab, docProblems, isInjured } from "./tabs";
import type { EditData } from "./tabs";
import { DocumentDialog, MeasurementDialog, TransferDialog } from "./dialogs";
import "./AthleteDetails.css";

type TabKey = "overview" | "details" | "groups" | "zones" | "results" | "metrics" | "injury" | "documents";
const TABS: TabKey[] = ["overview", "details", "groups", "zones", "results", "metrics", "injury", "documents"];
const EDITABLE: TabKey[] = ["details", "metrics", "injury"];
const NUMERIC = ["age", "experience", "height", "weight", "restingHR", "maxHR"];

const initials = (name: string) =>
  name
    .trim()
    .split(/\s+/)
    .map((p) => p[0])
    .join("")
    .slice(0, 2);

export default function AthleteDetails() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { t } = useLang();

  const [athlete, setAthlete] = useState<Athlete | null>(null);
  const [allGroups, setAllGroups] = useState<Group[]>([]);
  const [history, setHistory] = useState<AthleteMembership[]>([]);
  const [analytics, setAnalytics] = useState<AthleteAnalytics | null>(null);
  const [failed, setFailed] = useState(false);

  const [tab, setTab] = useState<TabKey>("overview");
  const [editing, setEditing] = useState(false);
  const [editData, setEditData] = useState<EditData>({});
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState(false);

  const [showTest, setShowTest] = useState(false);
  const [showGoal, setShowGoal] = useState(false);
  const [activeGoal, setActiveGoal] = useState<any>(null);
  const [goalMode, setGoalMode] = useState<"plan" | "review" | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [showTransfer, setShowTransfer] = useState(false);
  const [showMeasurement, setShowMeasurement] = useState(false);
  const [editingDoc, setEditingDoc] = useState<Partial<AthleteDocument> | null>(null);

  const load = useCallback(async () => {
    if (!id) return;
    try {
      setAthlete(await getAthlete(id));

      const [groupsList, hist] = await Promise.all([getGroups(), getMembershipHistory(id)]);
      setAllGroups(groupsList);
      setHistory(hist);

      // analytics are secondary: the page works without them
      getAthleteAnalytics(id).then(setAnalytics).catch((err) => console.error("Failed to load analytics:", err));
    } catch (err) {
      console.error("Failed to load athlete:", err);
      setFailed(true);
    }
  }, [id]);

  useEffect(() => {
    load();
  }, [load]);

  if (failed) return <div className="ap-message">{t("ap.loadFailed")}</div>;
  if (!athlete) return <div className="ap-message">{t("groups.loading")}</div>;

  // groups the athlete is in right now
  const activeIds = new Set(history.filter((m) => !m.leftAt).map((m) => m.groupId));
  const groups = allGroups.filter((g) => activeIds.has(g.id));

  const startEdit = () => {
    setEditData({ ...athlete });
    setSaveError(false);
    setEditing(true);
  };

  const changeField = (name: string, value: any) => setEditData((d) => ({ ...d, [name]: value }));

  const save = async () => {
    setSaving(true);
    setSaveError(false);
    try {
      const body: EditData = { ...editData };
      // an emptied number field would be coerced to 0: leave it out instead
      for (const key of NUMERIC) if (body[key] === "" || body[key] === null) delete body[key];
      // the injury flag and the legacy text field stay in step (dashboard and attendance read `injured`)
      const active = isInjured(body);
      body.injured = active;
      body.injuries = active ? body.injuryType || body.injuries || "" : "";
      if (!body.name?.trim()) body.name = athlete.name;

      setAthlete(await updateAthlete(athlete.id, body));
      setEditing(false);
    } catch (err) {
      console.error("Failed to save athlete:", err);
      setSaveError(true);
    } finally {
      setSaving(false);
    }
  };

  // tests / goals / measurements / documents are saved straight away (not part of the edit form)
  const patch = async (data: Partial<Athlete>) => setAthlete(await updateAthlete(athlete.id, { ...athlete, ...data }));

  const addTest = (test: any) => patch({ tests: [...(athlete.tests ?? []), test], zones: { ...athlete.zones, [test.sport]: test.zones } });
  // goals are goal_events (doc 18 §6): written through /goals, then the athlete is reloaded
  const reloadAthlete = async () => setAthlete(await getAthlete(athlete.id));

  const openGoal = (goal: any) => {
    setActiveGoal(goal);
    setGoalMode(goal.date && new Date(goal.date).getTime() < Date.now() ? "review" : "plan");
  };
  const saveGoalAction = async (goalId: string, data: any) => {
    // individual: saved for this athlete only, even when the race belongs to their group
    await saveGoalAthletePlan(goalId, athlete.id, goalMode === "plan" ? { plan: data } : { review: data });
    await reloadAthlete();
    setActiveGoal(null);
    setGoalMode(null);
  };

  // height / weight fields always follow the newest measurement
  const saveMeasurements = async (list: AthleteMeasurement[]) => {
    const sorted = [...list].sort((a, b) => a.date.localeCompare(b.date));
    const lastH = [...sorted].reverse().find((m) => m.height)?.height;
    const lastW = [...sorted].reverse().find((m) => m.weight)?.weight;
    await patch({ measurements: list, ...(lastH ? { height: lastH } : {}), ...(lastW ? { weight: lastW } : {}) });
  };

  const saveDocument = async (doc: AthleteDocument) => {
    const list = athlete.documents ?? [];
    await patch({ documents: list.some((d) => d.id === doc.id) ? list.map((d) => (d.id === doc.id ? doc : d)) : [...list, doc] });
    setEditingDoc(null);
  };

  const join = async (groupId: string) => {
    await createAthleteGroup({ athleteId: athlete.id, groupId });
    await load();
  };
  // leaving ends the membership; the row stays as history
  const leave = async (groupId: string) => {
    const active = history.find((m) => m.groupId === groupId && !m.leftAt);
    if (active) await deleteAthleteGroup(active.id);
    await load();
  };
  const transfer = async (toGroupId: string | null, reason: string) => {
    await transferAthlete(athlete.id, toGroupId, reason);
    setShowTransfer(false);
    await load();
  };

  const remove = async () => {
    try {
      await deleteAthlete(athlete.id);
      navigate("/athletes");
    } catch (err) {
      console.error("Failed to delete athlete:", err);
      setConfirmDelete(false);
    }
  };

  const injured = isInjured(athlete);
  const data = editing ? editData : athlete;
  const docIssues = docProblems(athlete.documents);

  return (
    <div className="ap-page">
      <Link to="/athletes" className="ap-back">
        <ArrowRight size={16} />
        {t("nav.athletes")}
      </Link>

      {/* ---------- header ---------- */}
      <header className="ap-head">
        <div className="ap-avatar">{initials(athlete.name)}</div>

        <div className="ap-head-main">
          <div className="ap-name">
            {editing && tab === "details" ? (
              <input className="ap-input big" value={editData.name ?? ""} onChange={(e) => changeField("name", e.target.value)} />
            ) : (
              <h1>{athlete.name || t("ap.unnamed")}</h1>
            )}
            {athlete.level && <span className="ap-pill teal">{athlete.level}</span>}
            {injured && <span className="ap-pill bad">{t("ap.activeInjury")}</span>}
          </div>
          <div className="ap-sub">
            {groups.length > 0 ? groups.map((g) => g.name).join(" · ") : t("ap.independent")}
            {athlete.age ? ` · ${t("ap.ageYears").replace("{n}", String(athlete.age))}` : ""}
          </div>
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
              <button className="ap-btn" onClick={() => navigate(`/schedule/athlete/${athlete.id}`)}>
                <Calendar size={16} />
                {t("ap.calendar")}
              </button>
              <button className="ap-btn" onClick={() => navigate(`/athletes/${athlete.id}/week`)}>
                <Calendar size={16} />
                {t("aw.seen")}
              </button>
              {EDITABLE.includes(tab) && (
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
          <button
            key={k}
            className={`ap-tab${tab === k ? " on" : ""}`}
            // leaving an editable tab mid-edit would silently keep the edit form: cancel it
            onClick={() => {
              if (editing) setEditing(false);
              setTab(k);
            }}
          >
            {t(`ap.tab.${k}`)}
            {k === "injury" && injured && <span className="ap-tab-badge">1</span>}
            {k === "documents" && docIssues > 0 && <span className="ap-tab-badge">{docIssues}</span>}
          </button>
        ))}
      </nav>

      {tab === "overview" && <OverviewTab athlete={athlete} analytics={analytics} onOpenZones={() => setTab("zones")} onOpenCalculator={() => setShowTest(true)} />}
      {tab === "details" && <DetailsTab data={data} editing={editing} onChange={changeField} />}
      {tab === "groups" && <MembershipTab groups={groups} allGroups={allGroups} history={history} onLeave={leave} onJoin={join} onTransfer={() => setShowTransfer(true)} />}
      {tab === "zones" && <ZonesTab athlete={athlete} onAddTest={() => setShowTest(true)} />}
      {tab === "results" && <ResultsTab athlete={athlete} onAddTest={() => setShowTest(true)} onAddGoal={() => setShowGoal(true)} onGoalAction={openGoal} />}
      {tab === "metrics" && (
        <MetricsTab
          data={data}
          editing={editing}
          onChange={changeField}
          measurements={athlete.measurements ?? []}
          onAddMeasurement={() => setShowMeasurement(true)}
          onDeleteMeasurement={(mid) => saveMeasurements((athlete.measurements ?? []).filter((m) => m.id !== mid))}
        />
      )}
      {tab === "injury" && <InjuryTab data={data} editing={editing} onChange={changeField} />}
      {tab === "documents" && (
        <DocumentsTab
          documents={athlete.documents ?? []}
          onEdit={setEditingDoc}
          onDelete={(did) => patch({ documents: (athlete.documents ?? []).filter((d) => d.id !== did) })}
        />
      )}

      {/* ---------- dialogs ---------- */}
      {showTest && (
        <AddTestModal
          onClose={() => setShowTest(false)}
          onAdd={(test) => {
            addTest(test);
            setShowTest(false);
          }}
        />
      )}
      {showGoal && (
        <GoalDialog
          fixedOwner={{ type: "athlete", id: athlete.id }}
          defaultDate={new Date().toISOString().slice(0, 10)}
          onClose={() => setShowGoal(false)}
          onSaved={() => {
            setShowGoal(false);
            reloadAthlete();
          }}
        />
      )}
      {activeGoal && goalMode && (
        <GoalActionModal
          goal={activeGoal}
          mode={goalMode}
          onClose={() => {
            setActiveGoal(null);
            setGoalMode(null);
          }}
          onSave={saveGoalAction}
        />
      )}
      {showTransfer && (
        <TransferDialog name={athlete.name} groups={allGroups} currentIds={groups.map((g) => g.id)} onTransfer={transfer} onClose={() => setShowTransfer(false)} />
      )}
      {showMeasurement && (
        <MeasurementDialog
          onClose={() => setShowMeasurement(false)}
          onSave={async (m) => {
            await saveMeasurements([...(athlete.measurements ?? []), m]);
            setShowMeasurement(false);
          }}
        />
      )}
      {editingDoc && <DocumentDialog doc={editingDoc} onSave={saveDocument} onClose={() => setEditingDoc(null)} />}

      {confirmDelete && (
        <div className="ap-modal-bg" onClick={() => setConfirmDelete(false)}>
          <div className="ap-modal" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true">
            <h3>{t("ap.deleteTitle").replace("{name}", athlete.name)}</h3>
            <p>{t("ap.deleteText")}</p>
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
