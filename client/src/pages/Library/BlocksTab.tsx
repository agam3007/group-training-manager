import { useCallback, useEffect, useState } from "react";
import { Pencil, Trash2 } from "lucide-react";
import type { BlockKind, Training, WorkoutBlock } from "@/shared/types";
import { deleteWorkoutBlock, getWorkoutBlocks, updateWorkoutBlock } from "@/api/workoutBlock";
import TrainingPopup from "@/components/calendar/components/trainingPopup/TrainingPopup";
import { BLOCKS_CHANGED, BLOCK_KINDS, applyKind, blockPreviewText } from "@/components/calendar/components/trainingPopup/components/blockTools";
import { useLang } from "@/i18n/LanguageContext";

const ICON: Record<string, string> = { swim: "🏊", bike: "🚴", run: "🏃" };

/** Library tab for reusable blocks (fixed warm-up, technique block, cool-down...). Editing reuses the workout editor. */
export default function BlocksTab() {
  const { t } = useLang();
  const [blocks, setBlocks] = useState<WorkoutBlock[]>([]);
  const [failed, setFailed] = useState(false);
  const [kind, setKind] = useState<BlockKind | "">("");
  const [editor, setEditor] = useState<{ block: WorkoutBlock; kind: string } | null>(null);
  const [confirmId, setConfirmId] = useState("");

  const load = useCallback(async () => {
    try {
      setBlocks(await getWorkoutBlocks());
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, []);
  useEffect(() => {
    load();
    window.addEventListener(BLOCKS_CHANGED, load);
    return () => window.removeEventListener(BLOCKS_CHANGED, load);
  }, [load]);

  const shown = blocks.filter((b) => !kind || b.kind === kind);
  const asTraining = (b: WorkoutBlock): Training => ({
    id: b.id,
    title: b.name,
    description: "",
    type: b.sport,
    steps: applyKind(b.steps, b.kind),
    notes: b.notes ?? "",
    goal: b.goal,
    skills: b.skills,
    emphasis: b.emphasis,
    successCriteria: b.successCriteria,
    creationDate: new Date(),
  });
  const toBlock = (tr: Training, prev: WorkoutBlock, kind = ""): Partial<WorkoutBlock> => ({
    name: tr.title || prev.name,
    kind: (kind || prev.kind) as BlockKind,
    sport: tr.type,
    steps: applyKind(tr.steps, (kind || prev.kind) as BlockKind),
    notes: tr.notes,
    goal: tr.goal,
    skills: tr.skills,
    emphasis: tr.emphasis,
    successCriteria: tr.successCriteria,
  });
  const run = async (fn: () => Promise<unknown>) => {
    setEditor(null);
    try {
      await fn();
      load();
    } catch {
      setFailed(true);
    }
  };
  const remove = async (id: string) => {
    setConfirmId("");
    try {
      await deleteWorkoutBlock(id);
      load();
    } catch {
      setFailed(true);
    }
  };

  return (
    <main className="lb-main">
      <div className="lb-filters">
        <select value={kind} onChange={(e) => setKind(e.target.value as BlockKind | "")} aria-label={t("blk.type")}>
          <option value="">{t("blk.allTypes")}</option>
          {BLOCK_KINDS.map((k) => (
            <option key={k} value={k}>
              {t(`blk.kind.${k}`)}
            </option>
          ))}
        </select>
      </div>
      <p className="lb-sub">{t("lb.blocksSub")}</p>
      {failed && <div className="lb-error">{t("board.loadFailed")}</div>}
      {shown.length === 0 && !failed && <div className="lb-empty">{t("lb.blockEmpty")}</div>}
      {shown.map((b) => (
        <div key={b.id} className="lb-card" style={{ cursor: "default" }}>
          <span className="lb-icon-sport">{ICON[b.sport] ?? "🏊"}</span>
          <span className="lb-card-main">
            <b>{b.name}</b>
            <span className="lb-pill">{t(`blk.kind.${b.kind}`)}</span>
            {b.goal && <span className="lb-card-meta"><b>{t("coach.goal")}:</b> {b.goal}</span>}
            <span className="lb-card-meta" style={{ whiteSpace: "pre-wrap" }}>
              {blockPreviewText(b.steps)}
            </span>
          </span>
          {confirmId === b.id ? (
            <span className="lb-confirm">
              {t("lb.blockDeleteConfirm")}
              <button className="lb-btn danger" onClick={() => remove(b.id)}>
                {t("common.delete")}
              </button>
              <button className="lb-btn" onClick={() => setConfirmId("")}>
                {t("board.close")}
              </button>
            </span>
          ) : (
            <>
              <button className="lb-btn" onClick={() => setEditor({ block: b, kind: b.kind })}>
                <Pencil size={14} /> {t("wt.edit")}
              </button>
              <button className="lb-icon danger" onClick={() => setConfirmId(b.id)} aria-label={t("common.delete")}>
                <Trash2 size={15} />
              </button>
            </>
          )}
        </div>
      ))}

      {editor && (
        <TrainingPopup
          training={asTraining(editor.block)}
          mode="libraryEdit"
          onClose={() => setEditor(null)}
          onSave={() => setEditor(null)}
          blockKind={editor.kind}
          onBlockKindChange={(k) => setEditor({ ...editor, kind: k })}
          onUpdateExisting={(tr) => run(() => updateWorkoutBlock(tr.id, toBlock(tr, editor.block, editor.kind)))}
        />
      )}
    </main>
  );
}
