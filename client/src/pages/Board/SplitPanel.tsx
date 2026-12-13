import { useEffect, useState } from "react";
import { Pencil, RotateCcw } from "lucide-react";
import type { Division, Facility, Group, SessionOccurrence, SessionSplit, SplitMove, Subgroup, VariantMode } from "@/shared/types";
import { removeLevelVariant, resetSessionSplit, saveLevelVariant, saveSessionSplit } from "@/api/sessions";
import { updateGroup } from "@/api/group";
import { facilitiesApi } from "@/api/orgSettings";
import { useLang } from "@/i18n/LanguageContext";
import { divisionsFor, laneLabel, lanesOf, subgroupOf } from "./splitUtils";
import "./SplitPanel.css";

interface Props {
  occ: SessionOccurrence;
  group: Group;
  /** the group's current members (athlete ids) */
  members: string[];
  nameOf: (id: string) => string;
  /** reload the board's data (the dialog stays open) */
  onReload: () => void;
  /** a level that does its own workout: the board opens the workout picker, key = `sg:<divisionId>:<subgroupId>` */
  onWriteVariantWorkout: (occ: SessionOccurrence, key: string, note?: string) => void;
}

/**
 * Levels and lanes of ONE session. The standing split lives on the group (group page); here the coach decides
 * what each level does in this session, can change the lanes for today only, and move an athlete for today only.
 */
export function SplitPanel({ occ, group, members, nameOf, onReload, onWriteVariantWorkout }: Props) {
  const { t } = useLang();
  const divisions = divisionsFor(group.divisions, occ.plannedTraining, occ.sports);
  const [split, setSplit] = useState<SessionSplit | undefined>(occ.split);
  const [facilities, setFacilities] = useState<Facility[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  // scale / note being typed per level
  const [draft, setDraft] = useState<Record<string, { mode: VariantMode; scale: number; note: string }>>({});

  useEffect(() => setSplit(occ.split), [occ.split]);
  useEffect(() => {
    facilitiesApi.all().then(setFacilities).catch(() => setFacilities([]));
  }, []);

  if (!divisions.length) return null;

  const facilityId = split?.facilityId ?? group.facilityId ?? "";
  const facility = facilities.find((f) => f.id === facilityId);
  const laneCount = facility?.laneCount ?? 8;

  const run = async (fn: () => Promise<SessionSplit>) => {
    setBusy(true);
    setError(false);
    try {
      setSplit(await fn());
      onReload();
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  };

  const variantOf = (d: Division, s: Subgroup) => split?.variants.find((v) => v.divisionId === d.id && v.subgroupId === s.id);
  const draftOf = (d: Division, s: Subgroup) => {
    const v = variantOf(d, s);
    return draft[s.id] ?? { mode: (v?.mode ?? "inherit") as VariantMode, scale: v?.scale ?? 80, note: v?.note ?? "" };
  };
  const setDraftOf = (s: Subgroup, patch: Partial<{ mode: VariantMode; scale: number; note: string }>, d: Division) =>
    setDraft((prev) => ({ ...prev, [s.id]: { ...draftOf(d, s), ...patch } }));

  const changeMode = (d: Division, s: Subgroup, mode: VariantMode) => {
    setDraftOf(s, { mode }, d);
    if (mode === "inherit") run(() => removeLevelVariant(occ.id, d.id, s.id));
  };

  const saveVariant = (d: Division, s: Subgroup) => {
    const dr = draftOf(d, s);
    if (dr.mode === "replaced") {
      onWriteVariantWorkout(occ, `sg:${d.id}:${s.id}`, dr.note || undefined);
      return;
    }
    run(() => saveLevelVariant(occ.id, d.id, s.id, { mode: dr.mode, scale: dr.scale, note: dr.note || undefined }));
  };

  const toggleLane = (s: Subgroup, lane: number) => {
    const cur = lanesOf(s, split);
    const next = cur.includes(lane) ? cur.filter((l) => l !== lane) : [...cur, lane].sort((a, b) => a - b);
    // an empty list would read as "no override": keep it as a real (empty) override by sending the full map
    run(() => saveSessionSplit(occ.id, { lanes: { ...(split?.lanes ?? {}), [s.id]: next } }));
  };
  const resetLanes = (s: Subgroup) => {
    const rest = { ...(split?.lanes ?? {}) };
    delete rest[s.id];
    run(() => saveSessionSplit(occ.id, { lanes: rest }));
  };

  // ---- athletes: one-off moves ----
  const moveAthlete = (d: Division, athleteId: string, subId: string) => {
    const standing = d.assignments[athleteId] ?? "";
    const others = (split?.moves ?? []).filter((m) => !(m.athleteId === athleteId && m.divisionId === d.id));
    const moves: SplitMove[] = subId === standing ? others : [...others, { athleteId, divisionId: d.id, subgroupId: subId || null }];
    run(() => saveSessionSplit(occ.id, { moves }));
  };

  // the move becomes the standing level of the athlete
  const makePermanent = async (d: Division, athleteId: string) => {
    const move = split?.moves.find((m) => m.athleteId === athleteId && m.divisionId === d.id);
    if (!move) return;
    setBusy(true);
    setError(false);
    try {
      const assignments = { ...d.assignments };
      if (move.subgroupId) assignments[athleteId] = move.subgroupId;
      else delete assignments[athleteId];
      const saved = await updateGroup(group.id, { divisions: (group.divisions ?? []).map((x) => (x.id === d.id ? { ...x, assignments } : x)) });
      if (!saved?.id) throw new Error("save failed");
      setSplit(await saveSessionSplit(occ.id, { moves: split!.moves.filter((m) => m !== move) }));
      onReload();
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="bd-adapt sp-panel">
      <div className="bd-adapt-head">
        <b>{t("sp.title")}</b>
        {!!(split?.lanes && Object.keys(split.lanes).length) || !!split?.variants.length || !!split?.moves.length ? (
          <button className="bd-link" disabled={busy} onClick={() => run(async () => { await resetSessionSplit(occ.id); return { id: occ.id, variants: [], moves: [], updatedAt: "" }; })}>
            <RotateCcw size={13} /> {t("sp.resetAll")}
          </button>
        ) : null}
      </div>

      {facilities.length > 0 && (
        <label className="sp-pool">
          <span>{t("sp.pool")}</span>
          <select value={facilityId} disabled={busy} onChange={(e) => run(() => saveSessionSplit(occ.id, { facilityId: e.target.value === (group.facilityId ?? "") ? null : e.target.value }))}>
            <option value="">{t("dv.noPool")}</option>
            {facilities.map((f) => (
              <option key={f.id} value={f.id}>
                {f.name}
              </option>
            ))}
          </select>
          {split?.facilityId && <span className="sp-tag">{t("sp.thisSessionOnly")}</span>}
        </label>
      )}

      {divisions.map((d) => (
        <div className="sp-division" key={d.id}>
          <div className="sp-dname">{d.name}</div>

          {d.subgroups.map((s) => {
            const dr = draftOf(d, s);
            const v = variantOf(d, s);
            const lanes = lanesOf(s, split);
            const overridden = !!split?.lanes?.[s.id];
            const people = members.filter((id) => subgroupOf(d, split, id)?.id === s.id);
            return (
              <div className="sp-sub" key={s.id} style={{ borderInlineStartColor: s.color ?? "#2563EB" }}>
                <div className="sp-subhead">
                  <b>{s.name}</b>
                  {s.coachName && <span className="sp-label">{s.coachName}</span>}
                  <span className="sp-count">{people.length}</span>
                  <span className="sp-names">{people.map(nameOf).join(", ")}</span>
                </div>

                {d.sports.includes("swim") && (
                  <div className="sp-lanes">
                    <span className="sp-label">{t("dv.lanes")}</span>
                    {Array.from({ length: Math.max(laneCount, ...lanes, 1) }, (_, i) => i + 1).map((n) => (
                      <button key={n} disabled={busy} className={`sp-lane${lanes.includes(n) ? " on" : ""}`} onClick={() => toggleLane(s, n)}>
                        {n}
                      </button>
                    ))}
                    {overridden && (
                      <>
                        <span className="sp-tag">{t("sp.thisSessionOnly")}</span>
                        <button className="bd-link" onClick={() => resetLanes(s)}>
                          {t("sp.backToDefault")}
                        </button>
                      </>
                    )}
                    {!overridden && !!lanes.length && <span className="sp-label">{laneLabel(lanes)}</span>}
                  </div>
                )}

                <div className="sp-variant">
                  <select value={dr.mode} disabled={busy} onChange={(e) => changeMode(d, s, e.target.value as VariantMode)}>
                    <option value="inherit">{t("sp.modeInherit")}</option>
                    <option value="scaled">{t("sp.modeScaled")}</option>
                    <option value="replaced">{t("sp.modeReplaced")}</option>
                  </select>
                  {dr.mode === "scaled" && (
                    <label className="sp-scale">
                      <input type="number" min={10} max={200} step={5} value={dr.scale} onChange={(e) => setDraftOf(s, { scale: Number(e.target.value) }, d)} />%
                    </label>
                  )}
                  {dr.mode !== "inherit" && (
                    <input className="bd-text sp-note" placeholder={t("board.notePlaceholder")} value={dr.note} onChange={(e) => setDraftOf(s, { note: e.target.value }, d)} />
                  )}
                  {dr.mode !== "inherit" && (
                    <button className="bd-btn" disabled={busy} onClick={() => saveVariant(d, s)}>
                      {dr.mode === "replaced" ? (
                        <>
                          <Pencil size={13} /> {t("sp.writeWorkout")}
                        </>
                      ) : (
                        t("common.save")
                      )}
                    </button>
                  )}
                </div>
                {v?.mode === "replaced" && <div className="sp-own">{t("board.ownWorkout")}: {v.training?.title || t("board.untitled")}</div>}
              </div>
            );
          })}

          {/* athletes with no level do the base workout */}
          {members.length > 0 && (
            <details className="sp-roster">
              <summary>{t("sp.moveAthletes")}</summary>
              {members.map((id) => {
                const cur = subgroupOf(d, split, id)?.id ?? "";
                const moved = !!split?.moves.some((m) => m.athleteId === id && m.divisionId === d.id);
                return (
                  <div className="sp-arow" key={id}>
                    <span>{nameOf(id)}</span>
                    <select value={cur} disabled={busy} onChange={(e) => moveAthlete(d, id, e.target.value)}>
                      <option value="">{t("dv.base")}</option>
                      {d.subgroups.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name}
                        </option>
                      ))}
                    </select>
                    {moved && (
                      <>
                        <span className="sp-tag">{t("sp.thisSessionOnly")}</span>
                        <button className="bd-link" disabled={busy} onClick={() => makePermanent(d, id)}>
                          {t("sp.makePermanent")}
                        </button>
                      </>
                    )}
                  </div>
                );
              })}
            </details>
          )}
        </div>
      ))}
      {error && <div className="bd-error">{t("board.error")}</div>}
    </div>
  );
}
