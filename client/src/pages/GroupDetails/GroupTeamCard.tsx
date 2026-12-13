import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Plus, X } from "lucide-react";
import type { AssignmentRole, Group, StaffAssignment, StaffListItem } from "@/shared/types";
import { getStaffList, updateStaff } from "@/api/staff";
import { useLang } from "@/i18n/LanguageContext";

const ROLES: AssignmentRole[] = ["responsible", "instructor", "assistant"];
const pad = (n: number) => n.toString().padStart(2, "0");
const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};
const isActive = (a: StaffAssignment) => !a.to || a.to >= today();

/**
 * The group's team: instructors and role holders, chosen ONLY from the staff list.
 * The assignment is stored on the staff member (same data as their page: hours and session staffing use it),
 * so adding someone here and on their own page is the same thing. Ending keeps the row as history.
 */
export function GroupTeamCard({ group }: { group: Group }) {
  const { t } = useLang();
  const [staff, setStaff] = useState<StaffListItem[]>([]);
  const [failed, setFailed] = useState(false);
  const [adding, setAdding] = useState(false);

  const load = useCallback(async () => {
    try {
      setStaff(await getStaffList());
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  const team = staff
    .flatMap((s) => s.assignments.filter((a) => a.groupId === group.id && isActive(a)).map((a) => ({ s, a })))
    .sort((x, y) => ROLES.indexOf(x.a.role) - ROLES.indexOf(y.a.role));

  const sessionsLabel = (a: StaffAssignment) =>
    a.slots && a.slots.length
      ? a.slots
          .map((i) => group.schedule[i])
          .filter(Boolean)
          .map((s) => `${t(`day.full.${s.day}`)} ${pad(s.start.hour)}:${pad(s.start.min)}`)
          .join(", ")
      : t("st.allSessions");

  const add = async (staffId: string, a: StaffAssignment) => {
    const member = staff.find((s) => s.id === staffId);
    if (!member) return;
    await updateStaff(staffId, { assignments: [...member.assignments, a] });
    setAdding(false);
    await load();
  };

  const end = async (staffId: string, assignmentId: string) => {
    const member = staff.find((s) => s.id === staffId);
    if (!member) return;
    await updateStaff(staffId, { assignments: member.assignments.map((x) => (x.id === assignmentId ? { ...x, to: today() } : x)) });
    await load();
  };

  return (
    <section className="gd-card">
      <div className="gd-card-head">
        <h3>{t("gt.title")}</h3>
        <button className="gd-icon-btn accent" onClick={() => setAdding(true)} title={t("gt.add")} aria-label={t("gt.add")}>
          <Plus size={18} />
        </button>
      </div>

      {failed && <div className="gd-empty">{t("board.error")}</div>}
      {!failed && team.length === 0 && <div className="gd-empty">{t("gt.empty")}</div>}
      {team.map(({ s, a }) => (
        <div className="gd-person" key={`${s.id}-${a.id}`}>
          <div className="gd-person-main">
            <Link to={`/staff/${s.id}`} className="gd-person-name">
              {s.name}
            </Link>
            <div className="gd-person-levels">
              <span className="gd-level-tag">{t(`st.assign.${a.role}`)}</span>
              <span className="gd-level-tag">{sessionsLabel(a)}</span>
            </div>
          </div>
          <button className="gd-icon-btn gd-remove" onClick={() => end(s.id, a.id)} title={t("gt.end")} aria-label={t("gt.end")}>
            <X size={16} />
          </button>
        </div>
      ))}

      {adding && <AddMemberDialog group={group} staff={staff.filter((s) => s.active)} onAdd={add} onClose={() => setAdding(false)} />}
    </section>
  );
}

function AddMemberDialog({
  group,
  staff,
  onAdd,
  onClose,
}: {
  group: Group;
  staff: StaffListItem[];
  onAdd: (staffId: string, a: StaffAssignment) => Promise<void>;
  onClose: () => void;
}) {
  const { t } = useLang();
  const [staffId, setStaffId] = useState("");
  const [role, setRole] = useState<AssignmentRole>("instructor");
  const [allSlots, setAllSlots] = useState(true);
  const [slots, setSlots] = useState<number[]>([]);
  const [from, setFrom] = useState(today());
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(false);

  const save = async () => {
    setSaving(true);
    setError(false);
    try {
      await onAdd(staffId, { id: Date.now().toString(), groupId: group.id, role, slots: allSlots || slots.length === 0 ? null : slots, from, to: null });
    } catch {
      setError(true);
      setSaving(false);
    }
  };

  return (
    <div className="gd-modal-bg" onClick={onClose}>
      <div className="gd-modal" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true">
        <div className="gd-modal-head">
          <h3>{t("gt.add")}</h3>
          <button className="gd-icon-btn" onClick={onClose} aria-label="close">
            <X size={18} />
          </button>
        </div>

        <div className="gd-form">
          <label>{t("gt.pickStaff")}</label>
          <select value={staffId} onChange={(e) => setStaffId(e.target.value)}>
            <option value="">{t("gt.pickStaffPlaceholder")}</option>
            {staff.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
          {staff.length === 0 && <div className="gd-empty">{t("gt.noStaff")}</div>}

          <label>{t("st.assignmentRole")}</label>
          <select value={role} onChange={(e) => setRole(e.target.value as AssignmentRole)}>
            {ROLES.map((r) => (
              <option key={r} value={r}>
                {t(`st.assign.${r}`)}
              </option>
            ))}
          </select>

          {group.schedule.length > 0 && (
            <>
              <label>{t("st.whichSessions")}</label>
              <label className="gt-check">
                <input type="checkbox" checked={allSlots} onChange={(e) => setAllSlots(e.target.checked)} />
                {t("st.allSessions")}
              </label>
              {!allSlots &&
                group.schedule.map((s, i) => (
                  <label className="gt-check" key={i}>
                    <input type="checkbox" checked={slots.includes(i)} onChange={(e) => setSlots(e.target.checked ? [...slots, i] : slots.filter((x) => x !== i))} />
                    {t(`day.full.${s.day}`)} {pad(s.start.hour)}:{pad(s.start.min)}–{pad(s.end.hour)}:{pad(s.end.min)}
                  </label>
                ))}
            </>
          )}

          <label>{t("st.fromDate")}</label>
          <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
        </div>

        {error && <div className="gd-empty">{t("board.error")}</div>}
        <div className="gd-modal-actions">
          <button className="gd-btn" onClick={onClose}>
            {t("groups.cancel")}
          </button>
          <button className="gd-btn primary" onClick={save} disabled={!staffId || !from || saving}>
            {t("common.save")}
          </button>
        </div>
      </div>
    </div>
  );
}
