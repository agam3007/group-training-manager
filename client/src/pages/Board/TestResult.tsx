/**
 * A test on the board (wireframe design/wireframes/test-protocols.html, screens 2–4):
 *  - TestChip: 🧪 on a test session; with the athlete's result: waiting (orange) or saved (purple)
 *  - TestResultDialog: the laps the watch recorded and the lap found for each measured step (or typed by hand),
 *    the results, and the zones they suggest (old vs new) — saved on the athlete, and in Intervals, only on approval.
 */
import { useEffect, useMemo, useState } from "react";
import { FlaskConical, X } from "lucide-react";
import type { SegmentData, SessionOccurrence, TestResultDef, TestSegment, TestSport, ZoneMeasure } from "@/shared/types";
import { clockOf, formatResult, lowerIsBetter, parseClock, resultValue, segmentOfLaps, zonesOf } from "@/shared/types";
import { dismissTestRun, getTestRun, saveTestRun, type RunView } from "@/api/tests";
import { useLang } from "@/i18n/LanguageContext";
import "./TestResult.css";

type T = (k: string) => string;
const words = (t: T) => ({ km: t("tp.km"), m: t("st.fac.m") });

// ---------------------------------------------------------------- the chip

export function TestChip({ occ, onOpen }: { occ: SessionOccurrence; onOpen?: (occ: SessionOccurrence) => void }) {
  const { t } = useLang();
  const test = occ.test;
  if (!test) return null;
  const run = test.run;
  const first = run?.summary?.[0];
  const sport = (occ.plannedTraining?.type ?? "run") as string;
  const open = (e: React.SyntheticEvent) => {
    e.stopPropagation();
    e.preventDefault();
    onOpen?.(occ);
  };
  const result = first ? `${first.name} ${formatResult(first.metric, first.value, sport, words(t))}` : "";
  const state = run?.status === "saved" ? "saved" : run?.status === "pending" ? "pend" : run?.status === "needsPick" ? "pend" : "";
  const text = run?.status === "saved" ? `🧪 ${result}` : run?.status === "pending" ? `🧪 ${t("tst.toApprove")}: ${result}` : run?.status === "needsPick" ? `🧪 ${t("tst.pickLap")}` : `🧪 ${t("tst.badge")}`;
  if (!onOpen || !state)
    return (
      <span className="tr-badge" title={test.name}>
        {text}
      </span>
    );
  return (
    <span role="button" tabIndex={0} className={`tr-chip ${state}`} title={test.name} onClick={open} onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && open(e)}>
      <bdi>{text}</bdi>
    </span>
  );
}

// ---------------------------------------------------------------- helpers

/** zone `i` of an array of zone tops, as on the athlete card ("≤135W", "136–184W", pace "2:04+") */
function zoneText(arr: number[] | undefined, i: number, measure: ZoneMeasure): string {
  if (!arr?.length || i >= arr.length) return "—";
  const f = (v: number) => (measure === "pace" ? clockOf(v) : String(Math.round(v)));
  const u = measure === "power" ? "W" : "";
  if (i === 0) return measure === "pace" ? `${f(arr[0])}+` : `≤${f(arr[0])}${u}`;
  return measure === "pace" ? `${f(arr[i - 1])}–${f(arr[i])}` : `${Math.round(arr[i - 1]) + 1}–${f(arr[i])}${u}`;
}

/** what the manual form asks for a segment, from what the results read */
function fieldsFor(defs: TestResultDef[], seg: TestSegment) {
  const f = new Set<keyof SegmentData>();
  for (const d of defs) {
    const uses = d.metric === "twoSegPace" || d.segment === seg;
    if (!uses) continue;
    if (d.metric === "avgPower") f.add("avgPower");
    if (d.metric === "avgHr") f.add("avgHr");
    if (d.metric === "maxHr") f.add("maxHr");
    if (d.metric === "time" || d.metric === "avgPace" || d.metric === "twoSegPace") f.add("sec");
    if (d.metric === "distance" || d.metric === "avgPace" || d.metric === "twoSegPace") f.add("meters");
  }
  return [...f];
}

const isClock = (metric: string) => metric === "time" || metric === "avgPace" || metric === "twoSegPace";

// ---------------------------------------------------------------- the window

export function TestResultDialog({
  occ,
  athleteId: initialAthlete,
  athletes,
  onClose,
  onSaved,
}: {
  occ: SessionOccurrence;
  athleteId?: string;
  /** a group session: whose test (the chosen athlete first) */
  athletes?: { id: string; name: string }[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const { t, lang } = useLang();
  const [athleteId, setAthleteId] = useState(initialAthlete ?? athletes?.[0]?.id ?? "");
  const [view, setView] = useState<RunView | null>(null);
  const [failed, setFailed] = useState(false);
  const [mode, setMode] = useState<"watch" | "manual">("watch");
  const [picks, setPicks] = useState<Partial<Record<TestSegment, number[]>>>({});
  const [pickFor, setPickFor] = useState<TestSegment>("A");
  const [manual, setManual] = useState<Partial<Record<TestSegment, Record<string, string>>>>({});
  const [edits, setEdits] = useState<Record<string, string>>({});
  const [approve, setApprove] = useState<Set<ZoneMeasure>>(new Set(["power", "hr", "pace"]));
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<RunView | null>(null);

  useEffect(() => {
    if (!athleteId) return;
    let live = true;
    setView(null);
    setFailed(false);
    setDone(null);
    setEdits({});
    getTestRun(occ.id, athleteId)
      .then((v) => {
        if (!live) return;
        setView(v);
        const hasLaps = !!v.run.laps?.length;
        setMode(v.run.source === "manual" || !hasLaps ? "manual" : "watch");
        setPicks(v.run.picks ?? {});
        const m: Partial<Record<TestSegment, Record<string, string>>> = {};
        for (const seg of ["A", "B"] as TestSegment[]) {
          const d = v.run.manual?.[seg];
          const plan = v.plans[seg];
          m[seg] = {
            sec: d?.sec ? clockOf(d.sec) : "",
            meters: String(d?.meters ?? plan?.meters ?? ""),
            avgPower: d?.avgPower ? String(d.avgPower) : "",
            avgHr: d?.avgHr ? String(d.avgHr) : "",
            maxHr: d?.maxHr ? String(d.maxHr) : "",
          };
        }
        setManual(m);
      })
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
  }, [occ.id, athleteId]);

  const p = view?.protocol;
  const sport = (p?.sport ?? view?.run.sport ?? "run") as TestSport;
  const segs = useMemo<TestSegment[]>(() => {
    const s = new Set<TestSegment>();
    for (const r of p?.results ?? []) {
      s.add(r.segment);
      if (r.metric === "twoSegPace") {
        s.add("A");
        s.add("B");
      }
    }
    return [...s].sort();
  }, [p]);

  // the segments' data: the laps chosen, or what was typed
  const segData = useMemo(() => {
    const out: Partial<Record<TestSegment, SegmentData>> = {};
    if (!view) return out;
    for (const seg of segs) {
      if (mode === "manual") {
        const m = manual[seg] ?? {};
        out[seg] = {
          sec: parseClock(m.sec ?? ""),
          meters: Number(m.meters) || view.plans[seg]?.meters,
          avgPower: Number(m.avgPower) || undefined,
          avgHr: Number(m.avgHr) || undefined,
          maxHr: Number(m.maxHr) || undefined,
        };
      } else {
        const laps = (view.run.laps ?? []).filter((l) => picks[seg]?.includes(l.index));
        if (!laps.length) continue;
        const d = segmentOfLaps(laps);
        out[seg] = { ...d, meters: d.meters ?? view.plans[seg]?.meters };
      }
    }
    return out;
  }, [view, segs, mode, manual, picks]);

  const computed = useMemo(() => Object.fromEntries((p?.results ?? []).map((r) => [r.id, resultValue(r, sport, segData)])), [p, sport, segData]);
  const valueOf = (r: TestResultDef): number | undefined => {
    const e = edits[r.id];
    if (e != null && e.trim() !== "") return isClock(r.metric) ? parseClock(e) : Number(e) || undefined;
    return computed[r.id];
  };
  const fmt = (r: { metric: string }, v: number) => formatResult(r.metric, v, sport, words(t));

  const previous = (r: TestResultDef) =>
    (view?.athlete.tests ?? [])
      .filter((x) => x.type === r.name && x.sport === sport && x.runId !== view?.run.id)
      .sort((a, b) => (b.date ?? "").localeCompare(a.date ?? ""))[0];

  const togglePick = (index: number) =>
    setPicks((cur) => {
      const list = cur[pickFor] ?? [];
      const next = list.includes(index) ? list.filter((i) => i !== index) : [...list, index].sort((a, b) => a - b);
      // a lap belongs to one segment
      const other: TestSegment = pickFor === "A" ? "B" : "A";
      return { ...cur, [pickFor]: next, [other]: (cur[other] ?? []).filter((i) => i !== index) };
    });

  const results = (p?.results ?? []).map((r) => ({ r, v: valueOf(r) }));
  const ready = results.length > 0 && results.every((x) => x.v != null && x.v > 0);

  const save = async () => {
    if (!view || !ready) return;
    setBusy(true);
    try {
      const values = Object.fromEntries(results.map(({ r, v }) => [r.id, v!]));
      const manualData =
        mode === "manual" ? Object.fromEntries(segs.map((s) => [s, Object.fromEntries(Object.entries(segData[s] ?? {}).filter(([, x]) => x != null))])) : undefined;
      const zones = [...approve].filter((m) => results.some(({ r }) => r.zones?.measure === m));
      const saved = await saveTestRun(occ.id, { athleteId, values, ...(mode === "manual" ? { manual: manualData } : { picks }), zones });
      setDone(saved);
      onSaved();
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  };
  const notNow = async () => {
    if (view && view.run.status !== "saved" && view.run.source === "watch") await dismissTestRun(occ.id, athleteId).catch(() => undefined);
    onSaved();
    onClose();
  };

  const start = new Date(occ.startTime);
  const name = view?.run.protocolName || occ.test?.name || "";
  const laps = view?.run.laps ?? [];
  const sameCount = !!view && laps.length === view.plan.length;
  const segOfLap = (i: number) => (picks.A?.includes(i) ? "A" : picks.B?.includes(i) ? "B" : "");
  const planLabel = (i: number) => {
    if (!sameCount || !view) return "";
    const s = view.plan[i];
    return s.rest ? t("tst.rest") : s.measure ? `📏 ${t("tst.segment")} ${s.measure}` : `${t("tst.step")} ${i + 1}`;
  };
  const anyMeters = laps.some((l) => l.meters);
  const anyPower = laps.some((l) => l.avgPower);
  const zoneDefs = results.filter(({ r, v }) => r.zones && v);

  return (
    <div className="bd-overlay" onMouseDown={onClose}>
      <div className="bd-dialog tr-dialog" onMouseDown={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-label={name}>
        <div className="bd-dlg-head">
          <FlaskConical size={20} className="bd-dlg-icon tr-icon" />
          <div className="bd-dlg-title">
            {name}
            <small>
              {t(`day.full.${start.getDay()}`)}{" "}
              <bdi dir="ltr">
                {start.getDate()}.{start.getMonth() + 1}
              </bdi>
              {view ? ` · ${view.athlete.name}` : ""}
              {view && mode === "watch" ? ` · ${t("tst.fromWatch")}` : ""}
            </small>
          </div>
          <button className="bd-icon-btn" onClick={onClose} aria-label={t("board.close")}>
            <X size={16} />
          </button>
        </div>

        <div className="tr-body">
          {athletes && athletes.length > 1 && (
            <label className="tr-who">
              {t("tst.athlete")}
              <select value={athleteId} onChange={(e) => setAthleteId(e.target.value)}>
                {athletes.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          {failed && <div className="bd-error">{t("board.error")}</div>}
          {!view && !failed && <div className="tr-hint">{t("common.loading")}</div>}
          {view && !p && <div className="tr-callout">{t("tst.protocolGone")}</div>}

          {view && p && done && (
            <div className="tr-done">
              <b>✓ {t("tst.savedOn").replace("{a}", view.athlete.name)}</b>
              <span>
                {done.run.zonesUpdated?.length ? t("tst.zonesSaved") : t("tst.noZonesSaved")}
                {done.run.intervals === "updated" && ` · ${t("tst.intervalsUpdated")}`}
                {done.run.intervals === "failed" && ` · ${t("tst.intervalsFailed")}`}
              </span>
              <button className="bd-btn bd-btn-primary" onClick={onClose}>
                {t("board.close")}
              </button>
            </div>
          )}

          {view && p && !done && (
            <>
              <div className="tr-modes">
                <button className={mode === "watch" ? "on" : ""} disabled={!laps.length} onClick={() => setMode("watch")}>
                  ⌚ {t("tst.fromWatch")}
                </button>
                <button className={mode === "manual" ? "on" : ""} onClick={() => setMode("manual")}>
                  ✎ {t("tst.manual")}
                </button>
                {!laps.length && <span className="tr-hint">{t("tst.noLaps")}</span>}
              </div>

              {mode === "watch" && laps.length > 0 && (
                <>
                  <div className="tr-sec">
                    {t("tst.laps")}{" "}
                    <small>{view.run.status === "needsPick" && !Object.values(picks).some((x) => x?.length) ? t("tst.pickHint") : t("tst.foundHint")}</small>
                  </div>
                  {segs.length > 1 && (
                    <div className="tr-modes small">
                      {t("tst.pickingFor")}
                      {segs.map((s) => (
                        <button key={s} className={pickFor === s ? "on" : ""} onClick={() => setPickFor(s)}>
                          {t("tst.segment")} {s}
                        </button>
                      ))}
                    </div>
                  )}
                  <div className="tr-laps">
                    <table>
                      <thead>
                        <tr>
                          <th>#</th>
                          {sameCount && <th>{t("tst.inProtocol")}</th>}
                          <th>{t("tst.time")}</th>
                          {anyMeters && <th>{t("tst.dist")}</th>}
                          {anyPower && <th>{t("tst.watts")}</th>}
                          <th>{t("tst.hr")}</th>
                          <th />
                        </tr>
                      </thead>
                      <tbody>
                        {laps.map((l) => {
                          const seg = segOfLap(l.index);
                          return (
                            <tr key={l.index} className={seg ? "hit" : ""} onClick={() => togglePick(l.index)}>
                              <td>{l.index + 1}</td>
                              {sameCount && <td>{planLabel(l.index)}</td>}
                              <td className="n">{clockOf(l.sec)}</td>
                              {anyMeters && <td className="n">{l.meters ? (l.meters >= 1000 ? `${(l.meters / 1000).toFixed(2)} ${t("tp.km")}` : `${l.meters} ${t("st.fac.m")}`) : ""}</td>}
                              {anyPower && <td className="n">{l.avgPower ?? ""}</td>}
                              <td className="n">{l.avgHr ?? ""}</td>
                              <td>{seg ? <span className="tr-picked">{`${t("tst.segment")} ${seg}`}</span> : <span className="tr-pick">{t("tst.choose")}</span>}</td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </>
              )}

              {mode === "manual" && (
                <div className="tr-manual">
                  <div className="tr-sec">
                    {t("tst.manualTitle")} <small>{t("tst.manualHint")}</small>
                  </div>
                  {segs.map((seg) => {
                    const fields = fieldsFor(p.results, seg);
                    const plan = view.plans[seg];
                    return (
                      <div key={seg} className="tr-mrow">
                        <b>
                          {t("tst.segment")} {seg}
                          {plan?.meters ? ` (${plan.meters >= 1000 ? `${plan.meters / 1000} ${t("tp.km")}` : `${plan.meters} ${t("st.fac.m")}`})` : plan?.sec ? ` (${clockOf(plan.sec)})` : ""}
                        </b>
                        {fields.map((f) => (
                          <label key={f}>
                            {t(`tst.field.${f}`)}
                            <input
                              dir="ltr"
                              value={manual[seg]?.[f] ?? ""}
                              placeholder={f === "sec" ? "m:ss" : ""}
                              onChange={(e) => setManual((m) => ({ ...m, [seg]: { ...(m[seg] ?? {}), [f]: e.target.value } }))}
                            />
                          </label>
                        ))}
                      </div>
                    );
                  })}
                </div>
              )}

              <div className="tr-big">
                {results.map(({ r, v }) => {
                  const prev = previous(r);
                  const better = prev && v ? (lowerIsBetter(r.metric) ? v < prev.value : v > prev.value) : undefined;
                  return (
                    <div key={r.id}>
                      <span>{r.name}</span>
                      <b dir="ltr">{v ? fmt(r, v) : "—"}</b>
                      <label className="tr-edit">
                        {t("tst.orType")}
                        <input
                          dir="ltr"
                          value={edits[r.id] ?? ""}
                          placeholder={computed[r.id] ? (isClock(r.metric) ? clockOf(computed[r.id]!) : String(computed[r.id])) : ""}
                          onChange={(e) => setEdits((x) => ({ ...x, [r.id]: e.target.value }))}
                        />
                      </label>
                      {prev && (
                        <small>
                          {t("tst.before")}: <bdi dir="ltr">{fmt(r, prev.value)}</bdi> ({new Date(prev.date).toLocaleDateString(lang, { day: "numeric", month: "numeric" })})
                          {better !== undefined && v !== prev.value && <span className={better ? "tr-up" : "tr-down"}>{better ? " ▲" : " ▼"}</span>}
                        </small>
                      )}
                    </div>
                  );
                })}
              </div>

              {zoneDefs.map(({ r, v }) => {
                const measure = r.zones!.measure;
                const now = (view.athlete.zones as Record<string, Partial<Record<ZoneMeasure, number[]>>> | undefined)?.[sport]?.[measure];
                const next = zonesOf(r, v!)!;
                return (
                  <div key={r.id} className="tr-zcmp">
                    <h5>
                      {t(`tst.zonesOf.${measure}`).replace("{s}", t(`lib.sport.${sport}`))}
                      <label>
                        <input
                          type="checkbox"
                          checked={approve.has(measure)}
                          onChange={() =>
                            setApprove((a) => {
                              const n = new Set(a);
                              if (n.has(measure)) n.delete(measure);
                              else n.add(measure);
                              return n;
                            })
                          }
                        />
                        {t("tst.updateZones")}
                      </label>
                    </h5>
                    <table>
                      <thead>
                        <tr>
                          <th>{t("tm.zone")}</th>
                          <th>{t("tst.now")}</th>
                          <th>{t("tst.newZones")}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {next.map((_, i) => (
                          <tr key={i}>
                            <td className={`z${i + 1}`}>Z{i + 1}</td>
                            <td className="n old">{zoneText(now, i, measure)}</td>
                            <td className="n new">{zoneText(next, i, measure)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                );
              })}
              {zoneDefs.length > 0 && <div className="tr-hint">{view.linked ? t("tst.alsoIntervals") : t("tst.notLinked")}</div>}
            </>
          )}
        </div>

        {view && p && !done && (
          <div className="tr-actions">
            <button className="bd-btn bd-btn-primary" disabled={!ready || busy} onClick={save}>
              {t("tst.save")}
            </button>
            <span className="grow" />
            <button className="bd-btn" onClick={notNow}>
              {t("tst.notNow")}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
