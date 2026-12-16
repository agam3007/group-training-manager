import { useEffect, useState } from "react";
import { Pencil, Plus, Trash2, X } from "lucide-react";
import type { Athlete, Division, Facility, Group, Subgroup, TrainingType } from "@/shared/types";
import { updateGroup } from "@/api/group";
import { ensureGroupAssignment, getStaffList } from "@/api/staff";
import { facilitiesApi } from "@/api/orgSettings";
import { useLang } from "@/i18n/LanguageContext";
import { SUBGROUP_COLORS, laneLabel } from "@/pages/Board/splitUtils";
import "./DivisionsCard.css";

const SPORTS: TrainingType[] = ["swim", "run", "bike", "gym"];
const uid = () => crypto.randomUUID().slice(0, 8);

interface Props {
  group: Group;
  athletes: Athlete[];
  onSaved: (g: Group) => void;
}

/**
 * Editor (popup) for the splits of the group into levels, per sport (e.g. swim: advanced / intermediate; run + bike: fast / easy).
 * One athlete sits in one level per division; no level = does the base workout. Lanes set here are the
 * defaults, a single session can override them from the board.
 */
function DivisionsDialog({ group, athletes, onSaved, onClose }: Props & { onClose: () => void }) {
  const { t } = useLang();
  const [divisions, setDivisions] = useState<Division[]>(group.divisions ?? []);
  const [facilityId, setFacilityId] = useState(group.facilityId ?? "");
  const [facilities, setFacilities] = useState<Facility[]>([]);
  const [staff, setStaff] = useState<{ id: string; name: string; active: boolean }[]>([]);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(false);
  // the level whose "add athletes" picker is open, and who is ticked in it
  const [picking, setPicking] = useState<string | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());

  useEffect(() => {
    facilitiesApi.all().then(setFacilities).catch(() => setFacilities([]));
    getStaffList()
      .then((list) => setStaff(list.map((s) => ({ id: s.id, name: s.name, active: s.active }))))
      .catch(() => setStaff([]));
  }, []);
  useEffect(() => {
    setDivisions(group.divisions ?? []);
    setFacilityId(group.facilityId ?? "");
    setDirty(false);
  }, [group.divisions, group.facilityId]);

  const facility = facilities.find((f) => f.id === facilityId);
  const laneCount = facility?.laneCount ?? 8;

  const change = (next: Division[]) => {
    setDivisions(next);
    setDirty(true);
  };
  const patchDivision = (id: string, patch: Partial<Division>) => change(divisions.map((d) => (d.id === id ? { ...d, ...patch } : d)));
  const patchSub = (d: Division, subId: string, patch: Partial<Subgroup>) =>
    patchDivision(d.id, { subgroups: d.subgroups.map((s) => (s.id === subId ? { ...s, ...patch } : s)) });

  const addDivision = () =>
    change([
      ...divisions,
      {
        id: uid(),
        name: "",
        sports: [(group.sport as TrainingType) && SPORTS.includes(group.sport as TrainingType) ? (group.sport as TrainingType) : "swim"],
        subgroups: [
          { id: uid(), name: t("dv.defaultSub1"), color: SUBGROUP_COLORS[0] },
          { id: uid(), name: t("dv.defaultSub2"), color: SUBGROUP_COLORS[1] },
        ],
        assignments: {},
      },
    ]);

  const addSub = (d: Division) =>
    patchDivision(d.id, { subgroups: [...d.subgroups, { id: uid(), name: "", color: SUBGROUP_COLORS[d.subgroups.length % SUBGROUP_COLORS.length] }] });

  const removeSub = (d: Division, subId: string) =>
    patchDivision(d.id, {
      subgroups: d.subgroups.filter((s) => s.id !== subId),
      assignments: Object.fromEntries(Object.entries(d.assignments).filter(([, sid]) => sid !== subId)),
    });

  const toggleSport = (d: Division, sport: TrainingType) => {
    const has = d.sports.includes(sport);
    if (has && d.sports.length === 1) return; // a division applies to at least one sport
    patchDivision(d.id, { sports: has ? d.sports.filter((s) => s !== sport) : [...d.sports, sport] });
  };

  const toggleLane = (d: Division, s: Subgroup, lane: number) => {
    const cur = s.lanes ?? [];
    patchSub(d, s.id, { lanes: cur.includes(lane) ? cur.filter((l) => l !== lane) : [...cur, lane].sort((a, b) => a - b) });
  };

  const memberIds = new Set(athletes.map((a) => a.id));
  // athletes of the level (only current members: a former member's old assignment stays hidden)
  const peopleOf = (d: Division, subId: string) => athletes.filter((a) => d.assignments[a.id] === subId);
  const unassigned = (d: Division) => athletes.filter((a) => !d.subgroups.some((s) => s.id === d.assignments[a.id]));

  const openPicker = (subId: string) => {
    setPicking(picking === subId ? null : subId);
    setPicked(new Set());
  };
  const togglePicked = (id: string) =>
    setPicked((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const confirmPicked = (d: Division, subId: string) => {
    const next = { ...d.assignments };
    picked.forEach((id) => {
      if (memberIds.has(id)) next[id] = subId;
    });
    patchDivision(d.id, { assignments: next });
    setPicking(null);
    setPicked(new Set());
  };
  const unassign = (d: Division, athleteId: string) => {
    const next = { ...d.assignments };
    delete next[athleteId];
    patchDivision(d.id, { assignments: next });
  };

  const save = async () => {
    // a nameless level / division is a mistake, not a choice
    const valid = divisions.every((d) => d.name.trim() && d.subgroups.every((s) => s.name.trim()));
    if (!valid) {
      setError(true);
      return;
    }
    setSaving(true);
    setError(false);
    try {
      const cleaned = divisions.map((d) => ({
        ...d,
        name: d.name.trim(),
        subgroups: d.subgroups.map((s) => ({ ...s, name: s.name.trim(), lanes: s.lanes?.length ? s.lanes : undefined })),
      }));
      const saved = await updateGroup(group.id, { divisions: cleaned, facilityId });
      if (!saved?.id) throw new Error("save failed");
      // every level instructor needs an active assignment in the group, or their hours would not count it
      const coaches = new Set(cleaned.flatMap((d) => d.subgroups.map((s) => s.coachId).filter((x): x is string => !!x)));
      await Promise.all([...coaches].map((id) => ensureGroupAssignment(id, group.id, "instructor").catch(() => false)));
      onSaved(saved);
      setDirty(false);
      onClose();
    } catch {
      setError(true);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="gd-modal-bg" onClick={onClose}>
    <div className="gd-modal wide dv-modal" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true">
      <div className="gd-modal-head">
        <h3>{t("dv.title")}</h3>
        <span className="dv-head-actions">
          <button className="gd-icon-btn accent" onClick={addDivision} title={t("dv.add")} aria-label={t("dv.add")}>
            <Plus size={18} />
          </button>
          <button className="gd-icon-btn" onClick={onClose} aria-label="close">
            <X size={18} />
          </button>
        </span>
      </div>

      <label className="dv-field">
        <span>{t("dv.pool")}</span>
        <select value={facilityId} onChange={(e) => { setFacilityId(e.target.value); setDirty(true); }}>
          <option value="">{t("dv.noPool")}</option>
          {facilities.map((f) => (
            <option key={f.id} value={f.id}>
              {f.name}
              {f.laneCount ? ` · ${f.laneCount} ${t("st.fac.lanes")}` : ""}
            </option>
          ))}
        </select>
      </label>

      {divisions.length === 0 && <div className="gd-empty">{t("dv.empty")}</div>}

      {divisions.map((d) => (
        <div className="dv-division" key={d.id}>
          <div className="dv-row">
            <input className="dv-name" placeholder={t("dv.namePlaceholder")} value={d.name} onChange={(e) => patchDivision(d.id, { name: e.target.value })} />
            <button className="gd-icon-btn" onClick={() => change(divisions.filter((x) => x.id !== d.id))} title={t("dv.remove")} aria-label={t("dv.remove")}>
              <Trash2 size={15} />
            </button>
          </div>

          <div className="dv-row dv-sports">
            <span className="dv-label">{t("dv.appliesTo")}</span>
            {SPORTS.map((sp) => (
              <button key={sp} className={`dv-chip${d.sports.includes(sp) ? " on" : ""}`} onClick={() => toggleSport(d, sp)}>
                {t(`dv.sport.${sp}`)}
              </button>
            ))}
          </div>

          {d.subgroups.map((s) => (
            <div className="dv-sub" key={s.id}>
              <div className="dv-row">
                <input
                  type="color"
                  className="dv-color"
                  value={s.color ?? SUBGROUP_COLORS[0]}
                  onChange={(e) => patchSub(d, s.id, { color: e.target.value })}
                  aria-label={t("dv.color")}
                />
                <input className="dv-name" placeholder={t("dv.subPlaceholder")} value={s.name} onChange={(e) => patchSub(d, s.id, { name: e.target.value })} />
                <span className="dv-count">{Object.values(d.assignments).filter((x) => x === s.id).length}</span>
                <button className="gd-icon-btn" onClick={() => removeSub(d, s.id)} title={t("dv.removeSub")} aria-label={t("dv.removeSub")}>
                  <X size={14} />
                </button>
              </div>
              <label className="dv-coach">
                <span className="dv-label">{t("dv.coach")}</span>
                <select
                  value={s.coachId ?? ""}
                  onChange={(e) => {
                    const member = staff.find((x) => x.id === e.target.value);
                    patchSub(d, s.id, { coachId: member?.id, coachName: member?.name });
                  }}
                >
                  <option value="">—</option>
                  {/* only active staff can be picked; the current instructor stays visible, marked, if no longer active */}
                  {s.coachId && !staff.some((x) => x.id === s.coachId) && (
                    <option value={s.coachId}>
                      {s.coachName ?? s.coachId} ({t("gt.inactive")})
                    </option>
                  )}
                  {staff
                    .filter((x) => x.active || x.id === s.coachId)
                    .map((x) => (
                      <option key={x.id} value={x.id}>
                        {x.name}
                        {x.active ? "" : ` (${t("gt.inactive")})`}
                      </option>
                    ))}
                </select>
              </label>
              {d.sports.includes("swim") && (
                <div className="dv-lanes">
                  <span className="dv-label">{t("dv.lanes")}</span>
                  {Array.from({ length: laneCount }, (_, i) => i + 1).map((n) => (
                    <button key={n} className={`dv-lane${(s.lanes ?? []).includes(n) ? " on" : ""}`} onClick={() => toggleLane(d, s, n)}>
                      {n}
                    </button>
                  ))}
                  {!!s.lanes?.length && <span className="dv-hint">{laneLabel(s.lanes)}</span>}
                </div>
              )}

              <div className="dv-members">
                {peopleOf(d, s.id).map((a) => (
                  <span className="dv-member" key={a.id}>
                    {a.name}
                    <button onClick={() => unassign(d, a.id)} aria-label={t("dv.unassign")} title={t("dv.unassign")}>
                      <X size={11} />
                    </button>
                  </span>
                ))}
                <button className="dv-link" onClick={() => openPicker(s.id)} disabled={!athletes.length}>
                  <Plus size={13} /> {t("dv.addAthletes")}
                </button>
              </div>

              {picking === s.id && (
                <div className="dv-picker">
                  {unassigned(d).length === 0 ? (
                    <div className="dv-hint">{t("dv.noneLeft")}</div>
                  ) : (
                    <>
                      <label className="dv-pick-all">
                        <input
                          type="checkbox"
                          checked={picked.size === unassigned(d).length}
                          onChange={(e) => setPicked(e.target.checked ? new Set(unassigned(d).map((a) => a.id)) : new Set())}
                        />
                        {t("dv.selectAll")} ({unassigned(d).length})
                      </label>
                      <div className="dv-pick-list">
                        {unassigned(d).map((a) => (
                          <label key={a.id} className="dv-pick-row">
                            <input type="checkbox" checked={picked.has(a.id)} onChange={() => togglePicked(a.id)} />
                            {a.name}
                          </label>
                        ))}
                      </div>
                    </>
                  )}
                  <div className="dv-pick-actions">
                    <button className="gd-btn" onClick={() => setPicking(null)}>
                      {t("board.close")}
                    </button>
                    <button className="gd-btn dv-save" disabled={picked.size === 0} onClick={() => confirmPicked(d, s.id)}>
                      {t("dv.confirmAdd").replace("{n}", String(picked.size))}
                    </button>
                  </div>
                </div>
              )}
            </div>
          ))}
          <button className="dv-link" onClick={() => addSub(d)}>
            <Plus size={13} /> {t("dv.addSub")}
          </button>

          {athletes.length > 0 && <div className="dv-hint">{t("dv.baseHint")} ({unassigned(d).length})</div>}
        </div>
      ))}

      {error && <div className="dv-error">{t("dv.error")}</div>}
      <div className="gd-modal-actions">
        <button className="gd-btn" onClick={onClose}>
          {t("board.close")}
        </button>
        <button className="gd-btn dv-save" disabled={saving || !dirty} onClick={save}>
          {t("common.save")}
        </button>
      </div>
    </div>
    </div>
  );
}

/** The card on the group page: a summary of the splits and a button that opens the editor. */
export function DivisionsCard({ group, athletes, onSaved }: Props) {
  const { t } = useLang();
  const [open, setOpen] = useState(false);
  const divisions = group.divisions ?? [];

  return (
    <section className="gd-card">
      <div className="gd-card-head">
        <h3>{t("dv.title")}</h3>
        <button className="gd-icon-btn accent" onClick={() => setOpen(true)} title={t("dv.edit")} aria-label={t("dv.edit")}>
          <Pencil size={16} />
        </button>
      </div>
      {divisions.length === 0 && <div className="gd-empty">{t("dv.empty")}</div>}
      {divisions.map((d) => (
        <div className="dv-sum" key={d.id}>
          <b>{d.name}</b>
          <span className="dv-hint">{d.sports.map((s) => t(`dv.sport.${s}`)).join(" · ")}</span>
          <div className="dv-sum-subs">
            {d.subgroups.map((s) => (
              <span className="dv-sum-sub" key={s.id} style={{ borderInlineStartColor: s.color ?? "#2563EB" }}>
                {s.name} · {Object.values(d.assignments).filter((x) => x === s.id).length}
                {s.coachName && ` · ${s.coachName}${s.coachInactive ? ` (${t("gt.inactive")})` : ""}`}
                {!!s.lanes?.length && ` · ${t("dv.lanes")} ${laneLabel(s.lanes)}`}
              </span>
            ))}
          </div>
        </div>
      ))}
      {divisions.length === 0 && (
        <button className="dv-link" onClick={() => setOpen(true)}>
          <Plus size={13} /> {t("dv.add")}
        </button>
      )}
      {open && <DivisionsDialog group={group} athletes={athletes} onSaved={onSaved} onClose={() => setOpen(false)} />}
    </section>
  );
}
