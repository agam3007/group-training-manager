import { useEffect, useMemo, useState } from "react";
import type { BlockKind, TrainingType, WorkoutBlock, WorkoutStep } from "@/shared/types";
import { createWorkoutBlock, getWorkoutBlocks } from "@/api/workoutBlock";
import { useLang } from "@/i18n/LanguageContext";
import { workoutStepsToText } from "../../utils";
import "./BlockTools.css";

/** Fired after a block is saved, so an open blocks list reloads without a page refresh. */
export const BLOCKS_CHANGED = "gtm:blocks-changed";

export const BLOCK_KINDS: BlockKind[] = ["warmup", "technique", "main", "cooldown", "other"];

export const kindOfSet = (setType?: string): BlockKind =>
  setType === "warmup"
    ? "warmup"
    : setType === "cooldown"
      ? "cooldown"
      : setType === "technique" || setType === "drill"
        ? "technique"
        : setType
          ? "main"
          : "other";

/** The block kind the content says: one section type -> that kind, several -> "other". */
export const kindFromSteps = (steps: WorkoutStep[]): BlockKind => {
  const kinds = [...new Set(steps.map((s) => kindOfSet(s.setType)))];
  return kinds.length === 1 ? kinds[0] : "other";
};

/** A block's kind decides the section its steps belong to ("other" keeps whatever the steps already say). */
export const applyKind = (steps: WorkoutStep[], kind: BlockKind): WorkoutStep[] =>
  kind === "other" ? steps : steps.map((s) => ({ ...s, setType: kind }));

/** Copies of the block's steps with fresh ids, so editing the workout never touches the saved block. */
export const copyBlockSteps = (steps: WorkoutStep[]): WorkoutStep[] =>
  steps.map(({ sport: _sport, ...st }) => ({ ...(JSON.parse(JSON.stringify(st)) as WorkoutStep), id: crypto.randomUUID() }));

/** The steps as text for a preview. A single-section block drops the "WARMUP:" header, since the block name and type already say it. */
export const blockPreviewText = (steps: WorkoutStep[]): string => {
  const text = workoutStepsToText(steps as any).trim();
  const headers = text.split("\n").filter((l) => /^[A-Z]+:$/.test(l.trim()));
  return headers.length <= 1 ? text.replace(/^[A-Z]+:\s*/, "").trim() : text;
};

interface Props {
  steps: WorkoutStep[];
  sport: TrainingType;
  /** The workout's title: it is the default block name. */
  title?: string;
  /** Adds copies of block steps to the active segment: warm-up goes first, everything else at the end. */
  onInsert: (steps: WorkoutStep[], atStart: boolean, block: WorkoutBlock) => void;
}

/** "Add block" and "Save as block" for the workout editor. A block is a saved part of a workout (warm-up, technique, cool-down...). */
export default function BlockTools({ steps, sport, title = "", onInsert }: Props) {
  const { t } = useLang();
  const [picker, setPicker] = useState(false);
  const [saver, setSaver] = useState(false);
  const [blocks, setBlocks] = useState<WorkoutBlock[]>([]);
  const [failed, setFailed] = useState(false);
  const [kindFilter, setKindFilter] = useState<BlockKind | "">("");
  const [justSaved, setJustSaved] = useState(false);

  // sections of the current segment: consecutive steps with the same set type
  const sections = useMemo(() => {
    const out: { type: string; steps: WorkoutStep[] }[] = [];
    for (const s of steps) {
      const last = out[out.length - 1];
      if (last && last.type === (s.setType ?? "")) last.steps.push(s);
      else out.push({ type: s.setType ?? "", steps: [s] });
    }
    return out;
  }, [steps]);
  const [picked, setPicked] = useState<boolean[]>([]);
  const [name, setName] = useState("");
  const [kind, setKind] = useState<BlockKind>("other");

  useEffect(() => {
    if (!picker) return;
    setFailed(false);
    getWorkoutBlocks()
      .then(setBlocks)
      .catch(() => setFailed(true));
  }, [picker]);

  const openSaver = () => {
    setPicked(sections.map(() => true));
    setName(title.trim());
    setKind(sections.length === 1 ? kindOfSet(sections[0].type) : "other");
    setFailed(false);
    setSaver(true);
  };
  const togglePick = (i: number) => {
    const next = picked.map((v, j) => (j === i ? !v : v));
    setPicked(next);
    const on = sections.filter((_, j) => next[j]);
    setKind(on.length === 1 ? kindOfSet(on[0].type) : "other");
  };
  const chosen = sections.filter((_, i) => picked[i]).flatMap((s) => s.steps);

  const save = async () => {
    const finalName = name.trim() || title.trim();
    if (!finalName || chosen.length === 0) return;
    try {
      await createWorkoutBlock({ name: finalName, kind, sport, steps: applyKind(copyBlockSteps(chosen), kind) });
      window.dispatchEvent(new Event(BLOCKS_CHANGED));
      setSaver(false);
      setJustSaved(true);
      setTimeout(() => setJustSaved(false), 2500);
    } catch {
      setFailed(true);
    }
  };

  const matchKind = (b: WorkoutBlock) => !kindFilter || b.kind === kindFilter;
  const shown = blocks.filter((b) => matchKind(b) && b.sport === sport);
  const others = blocks.filter((b) => matchKind(b) && b.sport !== sport);

  const row = (b: WorkoutBlock) => (
    <button
      key={b.id}
      className="bt-row"
      onClick={() => {
        onInsert(applyKind(copyBlockSteps(b.steps), b.kind), b.kind === "warmup", b);
        setPicker(false);
      }}
    >
      <b>{b.name}</b>
      <span className="bt-kind">{t(`blk.kind.${b.kind}`)}</span>
      <pre>{blockPreviewText(b.steps)}</pre>
    </button>
  );

  return (
    <span className="bt-bar">
      <button type="button" className="tp-mini accent" onClick={() => setPicker(true)}>
        + {t("blk.add")}
      </button>
      <button type="button" className="tp-mini" onClick={openSaver} disabled={steps.length === 0}>
        {t("blk.savePart")}
      </button>
      {justSaved && <span className="bt-ok">{t("blk.saved")}</span>}

      {picker && (
        <div className="bt-overlay" onClick={() => setPicker(false)}>
          <div className="bt-modal" onClick={(e) => e.stopPropagation()}>
            <div className="bt-head">
              <b>{t("blk.pickTitle")}</b>
              <button className="bt-x" onClick={() => setPicker(false)}>
                ✕
              </button>
            </div>
            <select className="bt-select" value={kindFilter} onChange={(e) => setKindFilter(e.target.value as BlockKind | "")} aria-label={t("blk.type")}>
              <option value="">{t("blk.allTypes")}</option>
              {BLOCK_KINDS.map((k) => (
                <option key={k} value={k}>
                  {t(`blk.kind.${k}`)}
                </option>
              ))}
            </select>
            <p className="bt-hint">{t("blk.copyHint")}</p>
            {failed && <div className="bt-err">{t("board.loadFailed")}</div>}
            <div className="bt-list">
              {shown.length === 0 && others.length === 0 && !failed && <div className="bt-empty">{t("blk.none")}</div>}
              {shown.map(row)}
              {others.length > 0 && <div className="bt-sep">{t("blk.otherSports")}</div>}
              {others.map(row)}
            </div>
          </div>
        </div>
      )}

      {saver && (
        <div className="bt-overlay" onClick={() => setSaver(false)}>
          <div className="bt-modal" onClick={(e) => e.stopPropagation()}>
            <div className="bt-head">
              <b>{t("blk.saveTitle")}</b>
              <button className="bt-x" onClick={() => setSaver(false)}>
                ✕
              </button>
            </div>
            <p className="bt-hint">{t("blk.saveWhich")}</p>
            <div className="bt-list">
              {sections.map((s, i) => (
                <label key={i} className="bt-row sel">
                  <input type="checkbox" checked={!!picked[i]} onChange={() => togglePick(i)} />
                  <div>
                    <b>{s.type ? s.type.toUpperCase() : t("blk.kind.other")}</b>
                    <pre>{blockPreviewText(s.steps)}</pre>
                  </div>
                </label>
              ))}
            </div>
            <div className="bt-form">
              <input autoFocus placeholder={title.trim() || t("blk.name")} value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === "Enter" && save()} />
              <select value={kind} onChange={(e) => setKind(e.target.value as BlockKind)}>
                {BLOCK_KINDS.map((k) => (
                  <option key={k} value={k}>
                    {t(`blk.kind.${k}`)}
                  </option>
                ))}
              </select>
              <button className="bt-btn primary" onClick={save} disabled={(!name.trim() && !title.trim()) || chosen.length === 0}>
                {t("blk.save")}
              </button>
            </div>
            {failed && <div className="bt-err">{t("blk.saveFailed")}</div>}
          </div>
        </div>
      )}
    </span>
  );
}
