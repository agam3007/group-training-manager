import { Spinner } from "@/components/shared/Spinner";
import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Plus, Search, SlidersHorizontal, X } from "lucide-react";
import type { Athlete, Group } from "@/shared/types";

import { createAthlete, getAthletes } from "@/api/athlete";
import { getAllAthleteGroups } from "@/api/athleteGroup";
import { getGroups } from "@/api/group";
import { AthleteCard } from "@/components/athletes";
import { athleteAge, isInjuredAthlete } from "@/components/athletes/athleteCard/AthleteCard";
import { useLang } from "@/i18n/LanguageContext";
import "./Athlete.css";

const INDEPENDENT = "__independent";

interface Filters {
  group: string;
  level: string;
  injury: "" | "active";
  status: "active" | "inactive" | "all";
  ageMin: string;
  ageMax: string;
}
// the list shows active athletes by default; those who left are one filter away
const NO_FILTERS: Filters = { group: "", level: "", injury: "", status: "active", ageMin: "", ageMax: "" };

const distinct = (values: (string | undefined)[]) =>
  [...new Set(values.filter((v): v is string => !!v))].sort((a, b) => a.localeCompare(b));

export default function AthletesPage() {
  const [athletes, setAthletes] = useState<Athlete[]>([]);
  const [groups, setGroups] = useState<Group[]>([]);
  const [memberships, setMemberships] = useState<{ athleteId: string; groupId: string }[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [filters, setFilters] = useState<Filters>(NO_FILTERS);
  const [filterOpen, setFilterOpen] = useState(false);
  const filterRef = useRef<HTMLDivElement>(null);

  const [creating, setCreating] = useState(false);
  const [newName, setNewName] = useState("");
  const [newLevel, setNewLevel] = useState("");
  const [newBirthDate, setNewBirthDate] = useState("");
  const [saving, setSaving] = useState(false);

  const navigate = useNavigate();
  const { t } = useLang();

  useEffect(() => {
    (async () => {
      try {
        const [a, g, m] = await Promise.all([getAthletes(), getGroups(), getAllAthleteGroups()]);
        setAthletes(a);
        setGroups(g);
        setMemberships(m);
      } catch (err) {
        console.error("Failed to load athletes:", err);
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

  const groupsOf = useMemo(() => {
    const byId = new Map(groups.map((g) => [g.id, g.name]));
    const map = new Map<string, string[]>();
    for (const m of memberships) {
      const name = byId.get(m.groupId);
      if (name) map.set(m.athleteId, [...(map.get(m.athleteId) ?? []), name]);
    }
    return map;
  }, [groups, memberships]);

  const memberIds = useMemo(() => {
    const map = new Map<string, Set<string>>();
    for (const m of memberships) map.set(m.athleteId, (map.get(m.athleteId) ?? new Set()).add(m.groupId));
    return map;
  }, [memberships]);

  const levels = useMemo(() => distinct(athletes.map((a) => a.level)), [athletes]);

  const activeFilters =
    (filters.group ? 1 : 0) + (filters.level ? 1 : 0) + (filters.injury ? 1 : 0) + (filters.status !== "active" ? 1 : 0) + (filters.ageMin || filters.ageMax ? 1 : 0);

  const isInactive = (a: Athlete) => a.status === "inactive";
  const activeCount = athletes.filter((a) => !isInactive(a)).length;

  const filtered = athletes.filter((a) => {
    if (!a.name.toLowerCase().includes(search.toLowerCase())) return false;
    if (filters.status === "active" && isInactive(a)) return false;
    if (filters.status === "inactive" && !isInactive(a)) return false;
    if (filters.level && a.level !== filters.level) return false;
    if (filters.injury === "active" && !isInjuredAthlete(a)) return false;
    const mine = memberIds.get(a.id);
    if (filters.group === INDEPENDENT && mine?.size) return false;
    if (filters.group && filters.group !== INDEPENDENT && !mine?.has(filters.group)) return false;
    const age = athleteAge(a) ?? 0;
    if (filters.ageMin && age < Number(filters.ageMin)) return false;
    if (filters.ageMax && age > Number(filters.ageMax)) return false;
    return true;
  });

  const closeModal = () => {
    setCreating(false);
    setNewName("");
    setNewLevel("");
    setNewBirthDate("");
  };

  const create = async () => {
    if (!newName.trim()) return;
    setSaving(true);
    try {
      const created = await createAthlete({
        name: newName.trim(),
        level: newLevel.trim(),
        ...(newBirthDate ? { birthDate: newBirthDate } : {}),
        tests: [],
        goals: [],
        zones: {},
      });
      navigate(`/athletes/${created.id}`);
    } catch (err) {
      console.error("Failed to create athlete:", err);
      setSaving(false);
    }
  };

  const groupName = (id: string) => groups.find((g) => g.id === id)?.name ?? id;

  return (
    <div className="ath-page">
      <div className="ath-title">
        <h1>{t("nav.athletes")}</h1>
        <span className="ath-count">{activeCount}</span>

        <button className="ath-primary ath-new" onClick={() => setCreating(true)}>
          <Plus size={16} />
          {t("ath.new")}
        </button>
      </div>
      <div className="ath-sub">{t("ath.subtitle")}</div>

      <div className="ath-toolbar">
        <div className="ath-search" ref={filterRef}>
          <Search size={16} className="ath-search-icon" />
          <input placeholder={t("ath.search")} value={search} onChange={(e) => setSearch(e.target.value)} />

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
              <label>{t("ath.filterGroup")}</label>
              <select value={filters.group} onChange={(e) => setFilters({ ...filters, group: e.target.value })}>
                <option value="">{t("groups.all")}</option>
                <option value={INDEPENDENT}>{t("ap.independent")}</option>
                {groups.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name}
                  </option>
                ))}
              </select>

              <label>{t("ath.filterStatus")}</label>
              <select value={filters.status} onChange={(e) => setFilters({ ...filters, status: e.target.value as Filters["status"] })}>
                <option value="active">{t("ath.statusActive")}</option>
                <option value="inactive">{t("ath.statusInactive")}</option>
                <option value="all">{t("groups.all")}</option>
              </select>

              <label>{t("ap.level")}</label>
              <select value={filters.level} onChange={(e) => setFilters({ ...filters, level: e.target.value })}>
                <option value="">{t("groups.all")}</option>
                {levels.map((l) => (
                  <option key={l} value={l}>
                    {l}
                  </option>
                ))}
              </select>

              <label>{t("ath.filterInjury")}</label>
              <select value={filters.injury} onChange={(e) => setFilters({ ...filters, injury: e.target.value as Filters["injury"] })}>
                <option value="">{t("groups.all")}</option>
                <option value="active">{t("ap.activeInjury")}</option>
              </select>

              <label>{t("ath.filterAge")}</label>
              <div className="ath-filter-age">
                <input type="number" min={0} placeholder={t("ath.from")} value={filters.ageMin} onChange={(e) => setFilters({ ...filters, ageMin: e.target.value })} />
                <input type="number" min={0} placeholder={t("ath.to")} value={filters.ageMax} onChange={(e) => setFilters({ ...filters, ageMax: e.target.value })} />
              </div>
            </div>
          )}
        </div>

        {/* what is currently filtered, in words, each removable */}
        {filters.status !== "active" && (
          <button className="ath-tag" onClick={() => setFilters({ ...filters, status: "active" })}>
            {filters.status === "inactive" ? t("ath.statusInactive") : `${t("ath.statusActive")} + ${t("ath.statusInactive")}`} <X size={12} />
          </button>
        )}
        {filters.group && (
          <button className="ath-tag" onClick={() => setFilters({ ...filters, group: "" })}>
            {filters.group === INDEPENDENT ? t("ap.independent") : groupName(filters.group)} <X size={12} />
          </button>
        )}
        {filters.level && (
          <button className="ath-tag" onClick={() => setFilters({ ...filters, level: "" })}>
            {filters.level} <X size={12} />
          </button>
        )}
        {filters.injury && (
          <button className="ath-tag" onClick={() => setFilters({ ...filters, injury: "" })}>
            {t("ap.activeInjury")} <X size={12} />
          </button>
        )}
        {(filters.ageMin || filters.ageMax) && (
          <button className="ath-tag" onClick={() => setFilters({ ...filters, ageMin: "", ageMax: "" })}>
            {t("ath.filterAge")} {filters.ageMin || "0"}–{filters.ageMax || "∞"} <X size={12} />
          </button>
        )}
      </div>

      {loading ? (
        <div className="ath-empty"><Spinner label={t("common.loading")} /></div>
      ) : filtered.length === 0 ? (
        <div className="ath-empty">{t("ath.empty")}</div>
      ) : (
        <div className="ath-grid">
          {filtered.map((a) => (
            <AthleteCard
              key={a.id}
              athlete={a}
              groupNames={groupsOf.get(a.id) ?? []}
              onOpen={() => navigate(`/athletes/${a.id}`)}
              onOpenCalendar={() => navigate(`/schedule/athlete/${a.id}`)}
            />
          ))}
        </div>
      )}

      {creating && (
        <div className="ath-modal-bg" onClick={closeModal}>
          <div className="ath-modal" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true">
            <h3>{t("ath.new")}</h3>

            <label>{t("ath.name")}</label>
            <input value={newName} onChange={(e) => setNewName(e.target.value)} autoFocus />

            <div className="ath-modal-row">
              <div>
                <label>{t("ap.level")}</label>
                <input value={newLevel} onChange={(e) => setNewLevel(e.target.value)} />
              </div>
              <div>
                <label>{t("ap.birthDate")}</label>
                <input
                  type="date"
                  max={new Date().toISOString().slice(0, 10)}
                  value={newBirthDate}
                  onChange={(e) => setNewBirthDate(e.target.value)}
                />
              </div>
            </div>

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
