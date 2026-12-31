import { useCallback, useEffect, useMemo, useState } from "react";
import { ArrowDown, ArrowUp, Blocks, Plus, Ruler, Search, Trash2, X } from "lucide-react";
import type { BlockKind, TestMetric, TestProtocol, TestResultDef, TestSegment, TestSport, WorkoutBlock, WorkoutStep, ZoneMeasure } from "@/shared/types";
import { TEST_METRICS, ZONE_TEMPLATES } from "@/shared/types";
import { createProtocol, deleteProtocol, getProtocols, TESTS_CHANGED, updateProtocol } from "@/api/tests";
import { partFromBlock, stepsFromText } from "@/pages/Board/workoutParts";
import { KIND_FILTERS, KindTag, useWorkoutBlocks } from "@/pages/Board/BlocksPanel";
import { kindFromSteps } from "@/components/calendar/components/trainingPopup/components/blockTools";
import { isLapStep, SPORT_COLOR, stepLabel } from "./testUtils";
import { useLang } from "@/i18n/LanguageContext";
import "./TestsTab.css";

const SPORTS: TestSport[] = ["bike", "run", "swim"];
/** which zones a result usually sets */
const MEASURE_OF: Partial<Record<TestMetric, ZoneMeasure>> = { avgPower: "power", avgHr: "hr", maxHr: "hr", avgPace: "pace", twoSegPace: "pace" };

/** a library block copied into the protocol (changing the block later does not change the protocol) */
interface BlockPart {
  id: string;
  blockId?: string;
  name: string;
  kind: BlockKind;
  steps: WorkoutStep[];
}

/** the test's own part (written in the text box) in the order of parts */
const OWN = "own";

interface Draft {
  id?: string;
  name: string;
  sport: TestSport;
  instructions: string;
  text: string;
  /** the test's own steps */
  steps: WorkoutStep[];
  /** library blocks in the protocol */
  blocks: BlockPart[];
  /** the parts in order: OWN and block part ids */
  order: string[];
  results: TestResultDef[];
  fromCatalog?: boolean;
}

/** A protocol's steps → its own steps and the blocks copied in, in their order. */
function draftOf(p?: TestProtocol): Draft {
  if (!p) return { name: "", sport: "bike", instructions: "", text: "", steps: [], blocks: [], order: [OWN], results: [] };
  const own: WorkoutStep[] = [];
  const blocks: BlockPart[] = [];
  const order: string[] = [];
  for (const st of p.steps ?? []) {
    if (st.part?.source === "block") {
      let b = blocks.find((x) => x.id === st.part!.id);
      if (!b) {
        b = { id: st.part.id, blockId: st.part.blockId, name: st.part.name, kind: st.part.kind, steps: [] };
        blocks.push(b);
        order.push(b.id);
      }
      b.steps.push(st);
    } else {
      own.push(st);
      if (!order.includes(OWN)) order.push(OWN);
    }
  }
  if (!order.includes(OWN)) order.push(OWN);
  return { id: p.id, name: p.name, sport: p.sport, instructions: p.instructions ?? "", text: p.text ?? "", steps: own, blocks, order, results: p.results ?? [], fromCatalog: p.fromCatalog };
}

/** All the steps in order; each keeps its part (the own part is named after the test), so a session shows the blocks by name. */
function stepsOf(d: Draft, own: WorkoutStep[] = d.steps): WorkoutStep[] {
  const kind = kindFromSteps(own);
  return d.order.flatMap((id): WorkoutStep[] => {
    if (id === OWN) return own.map((s) => ({ ...s, part: { id: OWN, name: d.name.trim(), kind, source: "written" as const } }));
    const b = d.blocks.find((x) => x.id === id);
    return b ? b.steps.map((s) => ({ ...s, part: { id: b.id, name: b.name, kind: b.kind, source: "block" as const, ...(b.blockId ? { blockId: b.blockId } : {}) } })) : [];
  });
}

/** a step without its part (the protocol gives the parts when it is saved) */
const withoutPart = (s: WorkoutStep): WorkoutStep => {
  const out = { ...s };
  delete out.part;
  return out;
};

/** The steps again from the text; the measured marks stay on the steps that read the same. */
function reparse(text: string, sport: TestSport, prev: WorkoutStep[]): WorkoutStep[] {
  const marks = new Map(prev.filter((s) => s.measure).map((s) => [stepLabel(s), s.measure]));
  const { steps } = stepsFromText(text, sport);
  return steps.map((st) => {
    const s = withoutPart(st);
    const m = marks.get(stepLabel(s));
    return m ? { ...s, measure: m } : s;
  });
}

/** Library tab: the coach's test protocols (wireframe test-protocols.html, screen 1). */
export default function TestsTab() {
  const { t } = useLang();
  const [list, setList] = useState<TestProtocol[]>([]);
  const [failed, setFailed] = useState(false);
  const [q, setQ] = useState("");
  const [draft, setDraft] = useState<Draft | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [confirmDel, setConfirmDel] = useState(false);
  /** the blocks library on the side of the editor */
  const [libOpen, setLibOpen] = useState(false);
  const [blockQ, setBlockQ] = useState("");
  const [blockKind, setBlockKind] = useState<BlockKind | "">("");
  const [dropOn, setDropOn] = useState(false);
  const [savedName, setSavedName] = useState("");
  const { blocks: libBlocks } = useWorkoutBlocks();

  const load = useCallback(async () => {
    try {
      setList(await getProtocols());
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  const shown = useMemo(() => {
    const text = q.trim().toLowerCase();
    return list.filter((p) => !text || p.name.toLowerCase().includes(text));
  }, [list, q]);

  const open = (p?: TestProtocol) => {
    setDraft(draftOf(p));
    setError("");
    setConfirmDel(false);
    setLibOpen(false);
  };
  const set = (patch: Partial<Draft>) => setDraft((d) => (d ? { ...d, ...patch } : d));

  const setText = (text: string) => setDraft((d) => (d ? { ...d, text } : d));
  const parseText = () => setDraft((d) => (d ? { ...d, steps: reparse(d.text, d.sport, d.steps) } : d));
  /** a click on a step: not measured → A → B → not measured */
  const nextMark = (cur?: TestSegment): TestSegment | undefined => (!cur ? "A" : cur === "A" ? "B" : undefined);
  const cycleMeasure = (partId: string, i: number) =>
    setDraft((d) => {
      if (!d) return d;
      if (partId === OWN) return { ...d, steps: d.steps.map((s, k) => (k === i ? { ...s, measure: nextMark(s.measure) } : s)) };
      return { ...d, blocks: d.blocks.map((b) => (b.id !== partId ? b : { ...b, steps: b.steps.map((s, k) => (k === i ? { ...s, measure: nextMark(s.measure) } : s)) })) };
    });

  /** a library block joins the protocol: a warm-up after the warm-ups on top, a cool-down at the end, anything else before the test's own part */
  const addBlock = (blk: WorkoutBlock) => {
    setDraft((d) => {
      if (!d) return d;
      const part = partFromBlock(blk);
      const bp: BlockPart = { id: part.id, blockId: blk.id, name: blk.name, kind: blk.kind, steps: part.steps.map(withoutPart) };
      const kindOf = (id: string) => (id === OWN ? "own" : d.blocks.find((b) => b.id === id)?.kind);
      let at = d.order.length;
      if (blk.kind === "warmup") {
        at = 0;
        while (at < d.order.length && kindOf(d.order[at]) === "warmup") at++;
      } else if (blk.kind !== "cooldown") at = d.order.indexOf(OWN);
      return { ...d, blocks: [...d.blocks, bp], order: [...d.order.slice(0, at), bp.id, ...d.order.slice(at)] };
    });
  };
  const moveBlock = (id: string, by: -1 | 1) =>
    setDraft((d) => {
      if (!d) return d;
      const i = d.order.indexOf(id);
      const j = i + by;
      if (i < 0 || j < 0 || j >= d.order.length) return d;
      const order = [...d.order];
      [order[i], order[j]] = [order[j], order[i]];
      return { ...d, order };
    });
  const removeBlock = (id: string) => setDraft((d) => (d ? { ...d, blocks: d.blocks.filter((b) => b.id !== id), order: d.order.filter((x) => x !== id) } : d));
  const shownBlocks = useMemo(() => {
    const text = blockQ.trim().toLowerCase();
    const found = libBlocks.filter((b) => (!text || b.name.toLowerCase().includes(text)) && (!blockKind || b.kind === blockKind));
    const sport = draft?.sport;
    return [...found.filter((b) => b.sport === sport), ...found.filter((b) => b.sport !== sport)];
  }, [libBlocks, blockQ, blockKind, draft?.sport]);

  const setResult = (id: string, patch: Partial<TestResultDef>) => setDraft((d) => (d ? { ...d, results: d.results.map((r) => (r.id === id ? { ...r, ...patch } : r)) } : d));
  const addResult = () =>
    setDraft((d) => {
      if (!d) return d;
      const metric: TestMetric = d.sport === "bike" ? "avgPower" : d.sport === "swim" ? "twoSegPace" : "avgPace";
      const measure = MEASURE_OF[metric]!;
      const r: TestResultDef = { id: crypto.randomUUID(), name: "", metric, segment: "A", factor: 100, zones: { measure, pcts: [...ZONE_TEMPLATES[measure]] } };
      return { ...d, results: [...d.results, r] };
    });
  const removeResult = (id: string) => setDraft((d) => (d ? { ...d, results: d.results.filter((r) => r.id !== id) } : d));
  const changeMetric = (r: TestResultDef, metric: TestMetric) => {
    const measure = MEASURE_OF[metric];
    // the zones follow the measure when the coach had not set other ones
    const zones = !measure ? undefined : r.zones?.measure === measure ? r.zones : { measure, pcts: [...ZONE_TEMPLATES[measure]] };
    setResult(r.id, { metric, zones, segment: metric === "twoSegPace" ? "A" : r.segment });
  };

  const save = async () => {
    if (!draft) return;
    const steps = stepsOf(draft, draft.text.trim() ? reparse(draft.text, draft.sport, draft.steps) : draft.steps);
    if (!draft.name.trim()) return setError(t("tst.needName"));
    const segs = new Set(steps.map((s) => s.measure).filter(Boolean));
    const needs = new Set(draft.results.flatMap((r) => (r.metric === "twoSegPace" ? ["A", "B"] : [r.segment])));
    if (draft.results.some((r) => !r.name.trim())) return setError(t("tst.needResultName"));
    if ([...needs].some((s) => !segs.has(s as TestSegment))) return setError(t("tst.needMeasured"));
    setBusy(true);
    setError("");
    try {
      const body: Partial<TestProtocol> = { name: draft.name.trim(), sport: draft.sport, instructions: draft.instructions, text: draft.text, steps, results: draft.results };
      const saved = draft.id ? await updateProtocol(draft.id, body) : await createProtocol(body);
      setList((l) => [...l.filter((x) => x.id !== saved.id), saved].sort((a, b) => a.sport.localeCompare(b.sport) || a.name.localeCompare(b.name)));
      // saved: the editor closes, the list shows it
      setDraft(null);
      setLibOpen(false);
      setSavedName(saved.name);
      setTimeout(() => setSavedName(""), 4000);
      window.dispatchEvent(new Event(TESTS_CHANGED));
    } catch {
      setError(t("board.error"));
    } finally {
      setBusy(false);
    }
  };
  const remove = async () => {
    if (!draft?.id) return;
    setBusy(true);
    try {
      await deleteProtocol(draft.id);
      setList((l) => l.filter((x) => x.id !== draft.id));
      setDraft(null);
      window.dispatchEvent(new Event(TESTS_CHANGED));
    } catch {
      setError(t("board.error"));
    } finally {
      setBusy(false);
    }
  };

  const metricLabel = (m: TestMetric) => t(`tst.metric.${m}`);
  const eq = (r: TestResultDef) =>
    r.metric === "twoSegPace"
      ? t("tst.eqTwo").replace("{n}", r.name || "…")
      : t("tst.eq").replace("{n}", r.name || "…").replace("{m}", metricLabel(r.metric)).replace("{s}", r.segment).replace("{f}", String(r.factor));

  const stepRows = (partId: string, steps: WorkoutStep[]) =>
    steps.map((s, i) =>
      isLapStep(s) ? (
        <div key={s.id ?? i} className={`tpr-st ${s.measure ? "measured" : ""}`}>
          <span className="tpr-k">{t(`blk.kind.${s.setType === "warmup" ? "warmup" : s.setType === "cooldown" ? "cooldown" : "main"}`)}</span>
          <span className="tpr-line" dir="auto">
            {stepLabel(s)}
          </span>
          <button className="tpr-meas" onClick={() => cycleMeasure(partId, i)} title={t("tst.measureHint")}>
            <Ruler size={12} /> {s.measure ? `${t("tst.measured")} · ${t("tst.segment")} ${s.measure}` : t("tst.measured")}
          </button>
        </div>
      ) : (
        <div key={s.id ?? i} className="tpr-head" dir="auto">
          {s.notes}
        </div>
      )
    );
  const moveBtns = (id: string, i: number, n: number) => (
    <>
      <button className="tpr-x" disabled={i === 0} onClick={() => moveBlock(id, -1)} title={t("tst.moveUp")} aria-label={t("tst.moveUp")}>
        <ArrowUp size={14} />
      </button>
      <button className="tpr-x" disabled={i === n - 1} onClick={() => moveBlock(id, 1)} title={t("tst.moveDown")} aria-label={t("tst.moveDown")}>
        <ArrowDown size={14} />
      </button>
    </>
  );

  return (
    <div className={`tpr${draft && libOpen ? " lib-open" : ""}`}>
      <div className="tpr-list">
        <button className="lb-btn primary tpr-new" onClick={() => open()}>
          <Plus size={15} /> {t("tst.new")}
        </button>
        <label className="tpr-search">
          <Search size={14} />
          <input value={q} placeholder={t("tst.search")} onChange={(e) => setQ(e.target.value)} />
        </label>
        {failed && <div className="lb-error">{t("board.loadFailed")}</div>}
        {!failed && list.length === 0 && <p className="tpr-hint">{t("tst.none")}</p>}
        {shown.map((p) => (
          <button key={p.id} className={`tpr-item ${draft?.id === p.id ? "on" : ""}`} style={{ ["--c" as string]: SPORT_COLOR[p.sport] }} onClick={() => open(p)}>
            <b>{p.name}</b>
            <span>
              {t(`lib.sport.${p.sport}`)}
              {p.results.length > 0 && ` · ${p.results.map((r) => r.name).join(" + ")}`}
              {p.steps.some((x) => x.part?.source === "block") && ` · ${t("tst.withBlocks")}`}
              {p.fromCatalog && !p.steps.length && ` · ${t("tst.toComplete")}`}
            </span>
          </button>
        ))}
        {savedName && <div className="tpr-saved">✓ {t("tst.saved").replace("{n}", savedName)}</div>}
        <p className="tpr-hint">{t("tst.ownNote")}</p>
      </div>

      {!draft ? (
        <div className="tpr-empty">{t("tst.pick")}</div>
      ) : (
        <div className="tpr-ed">
          {draft.fromCatalog && !draft.steps.length && !draft.blocks.length && <div className="tpr-callout">{t("tst.fromCatalog")}</div>}
          <div className="tpr-row2">
            <label className="tpr-fld">
              <span>{t("tst.name")}</span>
              <input value={draft.name} placeholder={t("tst.namePh")} onChange={(e) => set({ name: e.target.value })} />
            </label>
            <label className="tpr-fld">
              <span>{t("board.sport")}</span>
              <select value={draft.sport} onChange={(e) => setDraft((d) => (d ? { ...d, sport: e.target.value as TestSport, steps: d.text.trim() ? reparse(d.text, e.target.value as TestSport, d.steps) : d.steps } : d))}>
                {SPORTS.map((s) => (
                  <option key={s} value={s}>
                    {t(`lib.sport.${s}`)}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <label className="tpr-fld">
            <span>{t("tst.instructions")}</span>
            <textarea rows={2} value={draft.instructions} onChange={(e) => set({ instructions: e.target.value })} />
          </label>

          <section>
            <div className="tpr-sec">
              {t("tst.steps")} <small>{t("tst.stepsHint")}</small>
            </div>
            <div
              className={`tpr-parts${dropOn ? " drop" : ""}`}
              onDragOver={(e) => {
                if (!e.dataTransfer.types.includes("blockid")) return;
                e.preventDefault();
                e.dataTransfer.dropEffect = "copy";
                setDropOn(true);
              }}
              onDragLeave={() => setDropOn(false)}
              onDrop={(e) => {
                setDropOn(false);
                if (!e.dataTransfer.types.includes("blockid")) return;
                e.preventDefault();
                addBlock(JSON.parse(e.dataTransfer.getData("block")) as WorkoutBlock);
              }}
            >
              {draft.order.map((id, i) => {
                if (id === OWN)
                  return (
                    <div key={OWN} className="tpr-part own">
                      <div className="tpr-part-h">
                        <b>{t("tst.ownPart")}</b>
                        <small>{t("tst.ownPartHint")}</small>
                        <span className="grow" />
                        {draft.order.length > 1 && moveBtns(OWN, i, draft.order.length)}
                      </div>
                      <textarea className="tpr-text" rows={4} dir="auto" value={draft.text} placeholder={t("tst.textPh")} onChange={(e) => setText(e.target.value)} onBlur={parseText} />
                      <div className="tpr-steps">
                        {stepRows(OWN, draft.steps)}
                        {!draft.steps.length && <div className="tpr-hint">{t("tst.noSteps")}</div>}
                      </div>
                    </div>
                  );
                const b = draft.blocks.find((x) => x.id === id);
                if (!b) return null;
                return (
                  <div key={b.id} className="tpr-part">
                    <div className="tpr-part-h">
                      <KindTag kind={b.kind} />
                      <b dir="auto">{b.name}</b>
                      <small>{t("tst.fromLibrary")}</small>
                      <span className="grow" />
                      {moveBtns(b.id, i, draft.order.length)}
                      <button className="tpr-x" onClick={() => removeBlock(b.id)} title={t("tst.removeBlock")} aria-label={t("tst.removeBlock")}>
                        <X size={14} />
                      </button>
                    </div>
                    <div className="tpr-steps">{stepRows(b.id, b.steps)}</div>
                  </div>
                );
              })}
            </div>
            <div className="tpr-addblk">
              <button className={`tpr-link${libOpen ? " on" : ""}`} onClick={() => setLibOpen((x) => !x)}>
                <Blocks size={13} /> {libOpen ? t("tst.hideBlocks") : t("tst.addBlock")}
              </button>
            </div>
          </section>

          <section>
            <div className="tpr-sec">
              {t("tst.results")} <small>{t("tst.resultsHint")}</small>
            </div>
            <div className="tpr-results">
              {draft.results.map((r) => (
                <div key={r.id} className="tpr-res">
                  <div className="tpr-res-top">
                    <input className="tpr-nm" value={r.name} placeholder={t("tst.resultPh")} onChange={(e) => setResult(r.id, { name: e.target.value })} />
                    =
                    <select value={r.metric} onChange={(e) => changeMetric(r, e.target.value as TestMetric)}>
                      {TEST_METRICS.filter((m) => !(m === "avgPower" && draft.sport !== "bike") && !(m === "avgPace" && draft.sport === "bike") && !(m === "twoSegPace" && draft.sport === "bike")).map((m) => (
                        <option key={m} value={m}>
                          {metricLabel(m)}
                        </option>
                      ))}
                    </select>
                    {r.metric !== "twoSegPace" && (
                      <>
                        {t("tst.of")}
                        <select value={r.segment} onChange={(e) => setResult(r.id, { segment: e.target.value as TestSegment })}>
                          <option value="A">{t("tst.segment")} A</option>
                          <option value="B">{t("tst.segment")} B</option>
                        </select>
                      </>
                    )}
                    ×
                    <span className="tpr-fx">
                      <input type="number" min={1} max={200} value={r.factor} onChange={(e) => setResult(r.id, { factor: Number(e.target.value) || 100 })} />%
                    </span>
                    <button className="tpr-x" onClick={() => removeResult(r.id)} aria-label={t("common.delete")}>
                      <X size={14} />
                    </button>
                  </div>
                  <div className="tpr-eq">{eq(r)}</div>
                  <div className="tpr-zh">
                    {t("tst.zonesFrom")}
                    <select
                      value={r.zones?.measure ?? ""}
                      onChange={(e) => {
                        const m = e.target.value as ZoneMeasure | "";
                        setResult(r.id, { zones: m ? { measure: m, pcts: r.zones?.measure === m ? r.zones.pcts : [...ZONE_TEMPLATES[m]] } : undefined });
                      }}
                    >
                      <option value="">{t("tst.noZones")}</option>
                      {(["power", "hr", "pace"] as ZoneMeasure[]).filter((m) => !(m === "power" && draft.sport !== "bike")).map((m) => (
                        <option key={m} value={m}>
                          {t(`tst.zones.${m}`)}
                        </option>
                      ))}
                    </select>
                    {r.zones && <small>{r.zones.measure === "pace" ? t("tst.pctSpeed") : t("tst.pctOf").replace("{n}", r.name || "…")}</small>}
                  </div>
                  {r.zones && (
                    <div className="tpr-zones">
                      {r.zones.pcts.map((p, i) => (
                        <label key={i} className={`tpr-z z${i + 1}`}>
                          <span>Z{i + 1}</span>
                          <input
                            type="number"
                            value={p}
                            onChange={(e) => setResult(r.id, { zones: { ...r.zones!, pcts: r.zones!.pcts.map((x, k) => (k === i ? Number(e.target.value) || 0 : x)) } })}
                          />
                        </label>
                      ))}
                      <button className="tpr-link" onClick={() => setResult(r.id, { zones: { ...r.zones!, pcts: [...ZONE_TEMPLATES[r.zones!.measure]] } })}>
                        {t("tst.template")}
                      </button>
                    </div>
                  )}
                </div>
              ))}
              <button className="tpr-link" onClick={addResult}>
                + {t("tst.addResult")}
              </button>
            </div>
          </section>
          {draft.sport !== "bike" && <div className="tpr-callout">{t("tst.cssNote")}</div>}

          {error && <div className="lb-error">{error}</div>}
          <div className="tpr-actions">
            <button className="lb-btn primary" disabled={busy} onClick={save}>
              {t("common.save")}
            </button>
            <button className="lb-btn" onClick={() => setDraft(null)}>
              {t("board.close")}
            </button>
            <span className="grow" />
            {draft.id &&
              (confirmDel ? (
                <>
                  <span className="tpr-hint">{t("tst.delAsk")}</span>
                  <button className="lb-btn danger" disabled={busy} onClick={remove}>
                    {t("common.delete")}
                  </button>
                  <button className="lb-btn" onClick={() => setConfirmDel(false)}>
                    {t("board.close")}
                  </button>
                </>
              ) : (
                <button className="lb-btn" onClick={() => setConfirmDel(true)} aria-label={t("common.delete")}>
                  <Trash2 size={14} />
                </button>
              ))}
          </div>
        </div>
      )}

      {draft && libOpen && (
        <aside className="tpr-lib">
          <div className="tpr-lib-h">
            <Blocks size={15} />
            <b>{t("tst.blocksLib")}</b>
            <span className="grow" />
            <button className="tpr-x" onClick={() => setLibOpen(false)} aria-label={t("board.close")}>
              <X size={14} />
            </button>
          </div>
          <div className="tpr-hint">{t("tst.blocksLibHint")}</div>
          <label className="tpr-search">
            <Search size={14} />
            <input autoFocus value={blockQ} placeholder={t("bp.search")} onChange={(e) => setBlockQ(e.target.value)} />
          </label>
          <div className="bp-chips" role="group" aria-label={t("blk.type")}>
            <button className={blockKind === "" ? "on" : ""} onClick={() => setBlockKind("")}>
              {t("blk.all")}
            </button>
            {KIND_FILTERS.map((k) => (
              <button key={k} className={blockKind === k ? "on" : ""} onClick={() => setBlockKind(k)}>
                {t(`blk.kind.${k}`)}
              </button>
            ))}
          </div>
          <div className="tpr-lib-list">
            {shownBlocks.length === 0 && <div className="tpr-hint">{libBlocks.length ? t("bp.noMatch") : t("bp.empty")}</div>}
            {shownBlocks.map((blk) => (
              <button
                key={blk.id}
                className="tpr-pick"
                draggable
                onDragStart={(e) => {
                  e.dataTransfer.effectAllowed = "copy";
                  e.dataTransfer.setData("blockId", blk.id);
                  e.dataTransfer.setData("block", JSON.stringify(blk));
                }}
                onClick={() => addBlock(blk)}
                title={t("tst.blockClick")}
              >
                <KindTag kind={blk.kind} />
                <b dir="auto">{blk.name}</b>
                {blk.sport !== draft.sport && <small>{t(`lib.sport.${blk.sport}`)}</small>}
                <Plus size={14} className="tpr-pick-plus" />
              </button>
            ))}
          </div>
        </aside>
      )}
    </div>
  );
}
