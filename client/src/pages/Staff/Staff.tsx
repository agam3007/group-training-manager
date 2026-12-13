import { Spinner } from "@/components/shared/Spinner";
import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Plus, Search, SlidersHorizontal, X } from "lucide-react";
import type { Group, StaffListItem, StaffRole } from "@/shared/types";

import { createStaff, getStaffList } from "@/api/staff";
import { getGroups } from "@/api/group";
import StaffCard from "@/components/staff/StaffCard";
import { STAFF_ROLES, activeAssignments, areaLabel } from "@/components/staff/staffUtils";
import { useLang } from "@/i18n/LanguageContext";
import "../Athletes/Athlete.css";

interface Filters {
  role: "" | StaffRole;
  group: string;
  area: string;
  status: "" | "active" | "inactive";
}
const NO_FILTERS: Filters = { role: "", group: "", area: "", status: "" };

export default function StaffPage() {
  const [staff, setStaff] = useState<StaffListItem[]>([]);
  const [groups, setGroups] = useState<Group[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [filters, setFilters] = useState<Filters>(NO_FILTERS);
  const [filterOpen, setFilterOpen] = useState(false);
  const filterRef = useRef<HTMLDivElement>(null);

  const [creating, setCreating] = useState(false);
  const [newName, setNewName] = useState("");
  const [newRole, setNewRole] = useState<StaffRole>("coach");
  const [saving, setSaving] = useState(false);

  const navigate = useNavigate();
  const { t } = useLang();

  useEffect(() => {
    (async () => {
      try {
        const [s, g] = await Promise.all([getStaffList(), getGroups()]);
        setStaff(s);
        setGroups(g);
      } catch (err) {
        console.error("Failed to load staff:", err);
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  useEffect(() => {
    if (!filterOpen) return;
    const onDown = (e: MouseEvent) => {
      if (filterRef.current && !filterRef.current.contains(e.target as Node)) setFilterOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [filterOpen]);

  const areas = useMemo(() => [...new Set(staff.flatMap((s) => s.responsibilities))].sort((a, b) => a.localeCompare(b)), [staff]);

  const activeFilters = Object.values(filters).filter(Boolean).length;

  const filtered = staff.filter((s) => {
    if (!s.name.toLowerCase().includes(search.toLowerCase())) return false;
    if (filters.role && s.role !== filters.role) return false;
    if (filters.group && !activeAssignments(s).some((a) => a.groupId === filters.group)) return false;
    if (filters.area && !s.responsibilities.includes(filters.area)) return false;
    if (filters.status === "active" && !s.active) return false;
    if (filters.status === "inactive" && s.active) return false;
    return true;
  });

  const closeModal = () => {
    setCreating(false);
    setNewName("");
    setNewRole("coach");
  };

  const create = async () => {
    if (!newName.trim()) return;
    setSaving(true);
    try {
      const created = await createStaff({ name: newName.trim(), role: newRole, active: true, startDate: new Date().toISOString().slice(0, 10) });
      navigate(`/staff/${created.id}`);
    } catch (err) {
      console.error("Failed to create staff member:", err);
      setSaving(false);
    }
  };

  const groupName = (id: string) => groups.find((g) => g.id === id)?.name ?? id;

  return (
    <div className="ath-page">
      <div className="ath-title">
        <h1>{t("nav.staff")}</h1>
        <span className="ath-count">{staff.length}</span>

        <button className="ath-primary ath-new" onClick={() => setCreating(true)}>
          <Plus size={16} />
          {t("st.new")}
        </button>
      </div>
      <div className="ath-sub">{t("st.subtitle")}</div>

      <div className="ath-toolbar">
        <div className="ath-search" ref={filterRef}>
          <Search size={16} className="ath-search-icon" />
          <input placeholder={t("st.search")} value={search} onChange={(e) => setSearch(e.target.value)} />

          <button
            className={`ath-filter-btn${activeFilters ? " on" : ""}`}
            onClick={() => setFilterOpen((o) => !o)}
            title={t("groups.filter")}
            aria-label={t("groups.filter")}
            aria-expanded={filterOpen}
          >
            <SlidersHorizontal size={16} />
            {activeFilters > 0 && <span className="ath-filter-dot" />}
          </button>

          {filterOpen && (
            <div className="ath-filter-panel">
              <label>{t("st.role")}</label>
              <select value={filters.role} onChange={(e) => setFilters({ ...filters, role: e.target.value as Filters["role"] })}>
                <option value="">{t("groups.all")}</option>
                {STAFF_ROLES.map((r) => (
                  <option key={r} value={r}>
                    {t(`st.role.${r}`)}
                  </option>
                ))}
              </select>

              <label>{t("ath.filterGroup")}</label>
              <select value={filters.group} onChange={(e) => setFilters({ ...filters, group: e.target.value })}>
                <option value="">{t("groups.all")}</option>
                {groups.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name}
                  </option>
                ))}
              </select>

              <label>{t("st.area")}</label>
              <select value={filters.area} onChange={(e) => setFilters({ ...filters, area: e.target.value })}>
                <option value="">{t("groups.all")}</option>
                {areas.map((a) => (
                  <option key={a} value={a}>
                    {areaLabel(t, a)}
                  </option>
                ))}
              </select>

              <label>{t("st.status")}</label>
              <select value={filters.status} onChange={(e) => setFilters({ ...filters, status: e.target.value as Filters["status"] })}>
                <option value="">{t("groups.all")}</option>
                <option value="active">{t("st.active")}</option>
                <option value="inactive">{t("st.inactive")}</option>
              </select>
            </div>
          )}
        </div>

        {filters.role && (
          <button className="ath-tag" onClick={() => setFilters({ ...filters, role: "" })}>
            {t(`st.role.${filters.role}`)} <X size={12} />
          </button>
        )}
        {filters.group && (
          <button className="ath-tag" onClick={() => setFilters({ ...filters, group: "" })}>
            {groupName(filters.group)} <X size={12} />
          </button>
        )}
        {filters.area && (
          <button className="ath-tag" onClick={() => setFilters({ ...filters, area: "" })}>
            {areaLabel(t, filters.area)} <X size={12} />
          </button>
        )}
        {filters.status && (
          <button className="ath-tag" onClick={() => setFilters({ ...filters, status: "" })}>
            {t(`st.${filters.status}`)} <X size={12} />
          </button>
        )}
      </div>

      {loading ? (
        <div className="ath-empty"><Spinner label={t("common.loading")} /></div>
      ) : filtered.length === 0 ? (
        <div className="ath-empty">{t("st.empty")}</div>
      ) : (
        <div className="ath-grid">
          {filtered.map((s) => (
            <StaffCard key={s.id} staff={s} groups={groups} onOpen={() => navigate(`/staff/${s.id}`)} onOpenHours={() => navigate(`/staff/${s.id}?tab=hours`)} />
          ))}
        </div>
      )}

      {creating && (
        <div className="ath-modal-bg" onClick={closeModal}>
          <div className="ath-modal" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true">
            <h3>{t("st.new")}</h3>

            <label>{t("ath.name")}</label>
            <input value={newName} onChange={(e) => setNewName(e.target.value)} autoFocus />

            <label>{t("st.role")}</label>
            <select className="ath-select" value={newRole} onChange={(e) => setNewRole(e.target.value as StaffRole)}>
              {STAFF_ROLES.map((r) => (
                <option key={r} value={r}>
                  {t(`st.role.${r}`)}
                </option>
              ))}
            </select>

            <div className="ath-modal-actions">
              <button className="ath-secondary" onClick={closeModal}>
                {t("groups.cancel")}
              </button>
              <button className="ath-primary" onClick={create} disabled={!newName.trim() || saving}>
                {t("groups.create")}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
