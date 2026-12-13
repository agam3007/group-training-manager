import { Spinner } from "@/components/shared/Spinner";
import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Plus, Search, SlidersHorizontal, X } from "lucide-react";
import type { Group } from "@/shared/types";

import { createGroup, getGroups } from "@/api/group";
import { getAllAthleteGroups } from "@/api/athleteGroup";
import { GroupCard } from "@/components/groups";
import { groupLabel } from "@/components/groups/labels";
import { useLang } from "@/i18n/LanguageContext";
import "./Group.css";

const COLORS = ["#2563EB", "#0D9488", "#D97706", "#DC2626", "#7C3AED"];
const DAYS = [0, 1, 2, 3, 4, 5, 6];

interface Filters {
  coach: string;
  sport: string;
  level: string;
  days: number[];
}
const NO_FILTERS: Filters = { coach: "", sport: "", level: "", days: [] };

const distinct = (values: (string | undefined)[]) =>
  [...new Set(values.filter((v): v is string => !!v))].sort((a, b) => a.localeCompare(b));

export default function GroupsPage() {
  const [groups, setGroups] = useState<Group[]>([]);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [filters, setFilters] = useState<Filters>(NO_FILTERS);
  const [filterOpen, setFilterOpen] = useState(false);
  const filterRef = useRef<HTMLDivElement>(null);

  const [creating, setCreating] = useState(false);
  const [newName, setNewName] = useState("");
  const [newCoach, setNewCoach] = useState("");
  const [newColor, setNewColor] = useState(COLORS[0]);
  const [saving, setSaving] = useState(false);

  const navigate = useNavigate();
  const { t } = useLang();

  useEffect(() => {
    (async () => {
      try {
        const [data, relations] = await Promise.all([getGroups(), getAllAthleteGroups()]);
        setGroups(data);
        const byGroup: Record<string, number> = {};
        for (const r of relations as { groupId: string }[]) byGroup[r.groupId] = (byGroup[r.groupId] ?? 0) + 1;
        setCounts(byGroup);
      } catch (err) {
        console.error("Failed to load groups:", err);
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  // close the filter panel on outside click
  useEffect(() => {
    if (!filterOpen) return;
    const onDown = (e: MouseEvent) => {
      if (filterRef.current && !filterRef.current.contains(e.target as Node)) setFilterOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [filterOpen]);

  // filter options come from the groups themselves
  const options = useMemo(
    () => ({
      coaches: distinct(groups.map((g) => g.coach)),
      sports: distinct(groups.map((g) => g.sport)),
      levels: distinct(groups.map((g) => g.level)),
    }),
    [groups],
  );

  const activeFilters = (filters.coach ? 1 : 0) + (filters.sport ? 1 : 0) + (filters.level ? 1 : 0) + (filters.days.length ? 1 : 0);

  const filtered = groups.filter((g) => {
    if (!g.name.toLowerCase().includes(search.toLowerCase())) return false;
    if (filters.coach && g.coach !== filters.coach) return false;
    if (filters.sport && g.sport !== filters.sport) return false;
    if (filters.level && g.level !== filters.level) return false;
    if (filters.days.length && !g.schedule.some((s) => filters.days.includes(s.day))) return false;
    return true;
  });

  const toggleDay = (d: number) =>
    setFilters((f) => ({ ...f, days: f.days.includes(d) ? f.days.filter((x) => x !== d) : [...f.days, d] }));

  const closeModal = () => {
    setCreating(false);
    setNewName("");
    setNewCoach("");
    setNewColor(COLORS[0]);
  };

  const create = async () => {
    if (!newName.trim()) return;
    setSaving(true);
    try {
      const created = await createGroup({
        id: "",
        name: newName.trim(),
        coach: newCoach.trim(),
        color: newColor,
        schedule: [],
        sport: "",
        level: "",
        maxAthletes: 5,
        notes: [],
        goals: [],
      } satisfies Group);
      navigate(`/groups/${created.id}`);
    } catch (err) {
      console.error("Failed to create group:", err);
      setSaving(false);
    }
  };

  return (
    <div className="grp-page">
      <div className="grp-title">
        <h1>{t("nav.groups")}</h1>
        <span className="grp-count">{groups.length}</span>

        <button className="grp-primary grp-new" onClick={() => setCreating(true)}>
          <Plus size={16} />
          {t("groups.new")}
        </button>
      </div>
      <div className="grp-sub">{t("groups.subtitle")}</div>

      <div className="grp-toolbar">
        <div className="grp-search" ref={filterRef}>
          <Search size={16} className="grp-search-icon" />
          <input placeholder={t("groups.search")} value={search} onChange={(e) => setSearch(e.target.value)} />

          <button
            className={`grp-filter-btn${activeFilters ? " on" : ""}`}
            onClick={() => setFilterOpen((o) => !o)}
            title={t("groups.filter")}
            aria-label={t("groups.filter")}
            aria-expanded={filterOpen}
          >
            <SlidersHorizontal size={16} />
            {activeFilters > 0 && <span className="grp-filter-dot" />}
          </button>

          {filterOpen && (
            <div className="grp-filter-panel">
              <label>{t("groups.coach")}</label>
              <select value={filters.coach} onChange={(e) => setFilters({ ...filters, coach: e.target.value })}>
                <option value="">{t("groups.all")}</option>
                {options.coaches.map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>

              <label>{t("groups.sport")}</label>
              <select value={filters.sport} onChange={(e) => setFilters({ ...filters, sport: e.target.value })}>
                <option value="">{t("groups.all")}</option>
                {options.sports.map((s) => (
                  <option key={s} value={s}>{groupLabel(t, "group.sport", s)}</option>
                ))}
              </select>

              <label>{t("groups.level")}</label>
              <select value={filters.level} onChange={(e) => setFilters({ ...filters, level: e.target.value })}>
                <option value="">{t("groups.all")}</option>
                {options.levels.map((l) => (
                  <option key={l} value={l}>{groupLabel(t, "group.level", l)}</option>
                ))}
              </select>

              <label>{t("groups.days")}</label>
              <div className="grp-filter-days">
                {DAYS.map((d) => (
                  <button
                    key={d}
                    type="button"
                    className={`grp-filter-day${filters.days.includes(d) ? " sel" : ""}`}
                    onClick={() => toggleDay(d)}
                  >
                    {t(`day.short.${d}`)}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* what is currently filtered, in words, each removable */}
        {filters.coach && (
          <button className="grp-tag" onClick={() => setFilters({ ...filters, coach: "" })}>
            {filters.coach} <X size={12} />
          </button>
        )}
        {filters.sport && (
          <button className="grp-tag" onClick={() => setFilters({ ...filters, sport: "" })}>
            {groupLabel(t, "group.sport", filters.sport)} <X size={12} />
          </button>
        )}
        {filters.level && (
          <button className="grp-tag" onClick={() => setFilters({ ...filters, level: "" })}>
            {groupLabel(t, "group.level", filters.level)} <X size={12} />
          </button>
        )}
        {filters.days.length > 0 && (
          <button className="grp-tag" onClick={() => setFilters({ ...filters, days: [] })}>
            {[...filters.days].sort().map((d) => t(`day.short.${d}`)).join(" ")} <X size={12} />
          </button>
        )}
      </div>

      {loading ? (
        <div className="grp-empty"><Spinner label={t("common.loading")} /></div>
      ) : filtered.length === 0 ? (
        <div className="grp-empty">{t("groups.empty")}</div>
      ) : (
        <div className="grp-grid">
          {filtered.map((g) => (
            <GroupCard
              key={g.id}
              group={g}
              athleteCount={counts[g.id] ?? 0}
              onOpen={() => navigate(`/groups/${g.id}`)}
              onOpenCalendar={() => navigate(`/schedule/group/${g.id}`)}
            />
          ))}
        </div>
      )}

      {creating && (
        <div className="grp-modal-bg" onClick={closeModal}>
          <div className="grp-modal" onClick={(e) => e.stopPropagation()}>
            <h3>{t("groups.new")}</h3>

            <label>{t("groups.name")}</label>
            <input value={newName} onChange={(e) => setNewName(e.target.value)} autoFocus />

            <label>{t("groups.coach")}</label>
            <input value={newCoach} onChange={(e) => setNewCoach(e.target.value)} />

            <label>{t("groups.color")}</label>
            <div className="grp-colors">
              {COLORS.map((c) => (
                <button
                  key={c}
                  type="button"
                  className={`grp-color${c === newColor ? " sel" : ""}`}
                  style={{ background: c }}
                  onClick={() => setNewColor(c)}
                  aria-label={c}
                />
              ))}
            </div>

            <div className="grp-modal-actions">
              <button className="grp-secondary" onClick={closeModal}>
                {t("groups.cancel")}
              </button>
              <button className="grp-primary" onClick={create} disabled={!newName.trim() || saving}>
                {t("groups.create")}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
