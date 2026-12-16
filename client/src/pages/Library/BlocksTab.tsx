import { useCallback, useEffect, useMemo, useState } from "react";
import { Copy, FolderInput, Trash2 } from "lucide-react";
import type { BlockKind, Folder, Level, Training, WorkoutBlock } from "@/shared/types";
import { LEVELS } from "@/shared/types";
import { createWorkoutBlock, deleteWorkoutBlock, getWorkoutBlocks, updateWorkoutBlock } from "@/api/workoutBlock";
import { createFolder, deleteFolder, getFolders, updateFolder } from "@/api/folder";
import FolderTree from "./FolderTree";
import { folderAndDescendants, folderPath, folderRows } from "./folderUtils";
import TrainingPopup from "@/components/calendar/components/trainingPopup/TrainingPopup";
import { BLOCKS_CHANGED, BLOCK_KINDS, applyKind, blockPreviewText, kindFromSteps } from "@/components/calendar/components/trainingPopup/components/blockTools";
import { useLang } from "@/i18n/LanguageContext";

const ICON: Record<string, string> = { swim: "🏊", bike: "🚴", run: "🏃", gym: "🏋️" };
export const BLOCK_ALL = "__all";
export const BLOCK_NONE = "__none";

interface Props {
  /** selected folder (lifted so a new block made with "+ New" lands in it) */
  folder: string;
  onFolderChange: (folder: string) => void;
}

/**
 * Library tab for reusable blocks (fixed warm-up, technique block, cool-down...), sorted into their own folders.
 * A block moves to a folder by dragging its card onto the folder, or with the folder button on the card.
 */
export default function BlocksTab({ folder, onFolderChange }: Props) {
  const { t } = useLang();
  const [blocks, setBlocks] = useState<WorkoutBlock[]>([]);
  const [folders, setFolders] = useState<Folder[]>([]);
  const [failed, setFailed] = useState(false);
  const [kind, setKind] = useState<BlockKind | "">("");
  const [level, setLevel] = useState<Level | "">("");
  const [editor, setEditor] = useState<{ block: WorkoutBlock } | null>(null);
  const [confirmId, setConfirmId] = useState("");
  const [moveId, setMoveId] = useState("");
  const [dropOn, setDropOn] = useState("");

  const load = useCallback(async () => {
    try {
      const [bl, fo] = await Promise.all([getWorkoutBlocks(), getFolders()]);
      setBlocks(bl);
      setFolders(fo.filter((f) => f.scope === "blocks"));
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

  // the "move to folder" menu closes on any click outside it
  useEffect(() => {
    if (!moveId) return;
    const close = (e: MouseEvent) => {
      if (!(e.target as HTMLElement).closest(".lb-move")) setMoveId("");
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [moveId]);

  const folderOf = useCallback((b: WorkoutBlock) => (b.folderId && folders.some((f) => f.id === b.folderId) ? b.folderId : BLOCK_NONE), [folders]);
  const counts = useMemo(() => {
    const c: Record<string, number> = { [BLOCK_ALL]: blocks.length, [BLOCK_NONE]: 0 };
    for (const b of blocks) c[folderOf(b)] = (c[folderOf(b)] ?? 0) + 1;
    return c;
  }, [blocks, folderOf]);

  // a folder shows what is in it and in the folders inside it
  const inFolder = folder !== BLOCK_ALL && folder !== BLOCK_NONE ? folderAndDescendants(folders, folder) : null;
  const shown = blocks.filter(
    (b) => (folder === BLOCK_ALL || (inFolder ? inFolder.has(folderOf(b)) : folderOf(b) === folder)) && (!kind || b.kind === kind) && (!level || (b.levels ?? []).includes(level))
  );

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
    levels: b.levels,
    audience: b.audience,
    duration: b.duration,
    creationDate: new Date(),
  });
  const toBlock = (tr: Training, prev: WorkoutBlock): Partial<WorkoutBlock> => ({
    name: tr.title || prev.name,
    kind: kindFromSteps(tr.steps),
    sport: tr.type,
    steps: tr.steps,
    notes: tr.notes,
    goal: tr.goal,
    skills: tr.skills,
    emphasis: tr.emphasis,
    successCriteria: tr.successCriteria,
    levels: tr.levels,
    audience: tr.audience,
    duration: tr.duration,
  });
  /**
   * The screen changes at once (`local`), the server catches up in the background. The list is only
   * reloaded when the server refuses, so a slow connection never shows the old data or an empty list.
   */
  const run = async (fn: () => Promise<WorkoutBlock | void>, local: (list: WorkoutBlock[]) => WorkoutBlock[]) => {
    setEditor(null);
    setBlocks(local);
    try {
      const saved = await fn();
      if (saved) setBlocks((list) => list.map((x) => (x.id === saved.id ? saved : x)));
    } catch {
      setFailed(true);
      load();
    }
  };
  /** Makes a copy next to the original (same folder) and opens it for editing. */
  const duplicate = async (b: WorkoutBlock) => {
    try {
      const { id: _id, createdAt: _c, ...rest } = b;
      const copy = await createWorkoutBlock({
        ...rest,
        name: `${b.name} (${t("lb.copySuffix")})`,
        steps: b.steps.map((st) => ({ ...st, id: crypto.randomUUID() })),
      });
      setBlocks((list) => [...list, copy]);
      setEditor({ block: copy });
    } catch {
      setFailed(true);
    }
  };
  const remove = async (id: string) => {
    setConfirmId("");
    await run(() => deleteWorkoutBlock(id), (list) => list.filter((x) => x.id !== id));
  };
  const moveTo = async (id: string, target: string) => {
    setMoveId("");
    setDropOn("");
    const b = blocks.find((x) => x.id === id);
    if (!b || folderOf(b) === target || target === BLOCK_ALL) return;
    await run(
      () => updateWorkoutBlock(id, { folderId: target === BLOCK_NONE ? "" : target }),
      (list) => list.map((x) => (x.id === id ? { ...x, folderId: target === BLOCK_NONE ? undefined : target } : x))
    );
  };
  const addFolder = async (name: string, parentId?: string) => {
    try {
      const f = await createFolder(name, "blocks", parentId);
      await load();
      onFolderChange(f.id);
    } catch {
      setFailed(true);
    }
  };

  const renameFolder = async (id: string, name: string) => {
    try {
      await updateFolder(id, { name });
      load();
    } catch {
      setFailed(true);
    }
  };
  const moveFolder = async (id: string, parentId?: string) => {
    try {
      await updateFolder(id, { parentId: parentId ?? "" });
      load();
    } catch {
      setFailed(true);
    }
  };
  const removeFolder = async (id: string) => {
    try {
      await deleteFolder(id);
      if (folder === id) onFolderChange(BLOCK_ALL);
      await load();
    } catch {
      setFailed(true);
    }
  };
  // move menu: every folder by its full path
  const folderChoices = [
    ...folderRows(folders).map(({ folder: f }) => ({ id: f.id, name: folderPath(folders, f.id) })),
    { id: BLOCK_NONE, name: t("lb.noFolder") },
  ];


  return (
    <div className="lb-body">
      <FolderTree
        folders={folders}
        topRows={[{ id: BLOCK_ALL, name: t("lb.all") }]}
        bottomRows={[{ id: BLOCK_NONE, name: t("lb.noFolder") }]}
        noDrop={[BLOCK_ALL]}
        selected={folder}
        counts={counts}
        dropOn={dropOn}
        onDropOn={setDropOn}
        onSelect={onFolderChange}
        onDrop={(id, e) => moveTo(e.dataTransfer.getData("blockId"), id)}
        onCreate={addFolder}
        onRename={renameFolder}
        onDelete={removeFolder}
        onMoveFolder={moveFolder}
        hint={t("lb.dragHint")}
      />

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
          <select value={level} onChange={(e) => setLevel(e.target.value as Level | "")} aria-label={t("coach.level")}>
            <option value="">{t("lb.levelAll")}</option>
            {LEVELS.map((l) => (
              <option key={l} value={l}>
                {t(`lvl.${l}`)}
              </option>
            ))}
          </select>
        </div>
        <p className="lb-sub">{t("lb.blocksSub")}</p>
        {failed && <div className="lb-error">{t("board.loadFailed")}</div>}
        {shown.length === 0 && !failed && <div className="lb-empty">{t("lb.blockEmpty")}</div>}
        {shown.map((b) => (
          <div
            key={b.id}
            className="lb-card lb-block-card"
            role="button"
            tabIndex={0}
            title={t("lb.clickToEdit")}
            // a click on the card opens the block in the editor; the buttons on it keep their own actions
            onClick={() => setEditor({ block: b })}
            onKeyDown={(e) => {
              if (e.target === e.currentTarget && (e.key === "Enter" || e.key === " ")) {
                e.preventDefault();
                setEditor({ block: b });
              }
            }}
            draggable
            onDragStart={(e) => {
              e.dataTransfer.setData("blockId", b.id);
              e.dataTransfer.effectAllowed = "move";
            }}
            onDragEnd={() => setDropOn("")}
          >
            <span className="lb-icon-sport">{ICON[b.sport] ?? "🏊"}</span>
            <span className="lb-card-main">
              <b>{b.name}</b>
              <span className="lb-pill">
                {t(`blk.kind.${b.kind}`)}
                {b.levels?.length ? ` · ${b.levels.map((l) => t(`lvl.${l}`)).join(", ")}` : ""}
                {b.duration ? ` · ${b.duration} ${t("plan.min")}` : ""}
              </span>
              {b.goal && (
                <span className="lb-card-meta">
                  <b>{t("coach.goal")}:</b> {b.goal}
                </span>
              )}
              <span className="lb-card-meta" style={{ whiteSpace: "pre-wrap" }}>
                {blockPreviewText(b.steps)}
              </span>
            </span>
            {confirmId === b.id ? (
              <span className="lb-confirm" onClick={(e) => e.stopPropagation()}>
                {t("lb.blockDeleteConfirm")}
                <button className="lb-btn danger" onClick={() => remove(b.id)}>
                  {t("common.delete")}
                </button>
                <button className="lb-btn" onClick={() => setConfirmId("")}>
                  {t("board.close")}
                </button>
              </span>
            ) : (
              <span className="lb-card-actions" onClick={(e) => e.stopPropagation()}>
                <button className="lb-icon" onClick={() => duplicate(b)} aria-label={t("lb.duplicate")} title={t("lb.duplicate")}>
                  <Copy size={16} />
                </button>
                <span className="lb-move">
                  <button className="lb-icon" onClick={() => setMoveId(moveId === b.id ? "" : b.id)} aria-label={t("lb.moveTo")} title={t("lb.moveTo")} aria-expanded={moveId === b.id}>
                    <FolderInput size={16} />
                  </button>
                  {moveId === b.id && (
                    <span className="lb-move-menu" role="menu">
                      <b>{t("lb.moveTo")}</b>
                      {folderChoices.map((f) => (
                        <button key={f.id} role="menuitem" className={folderOf(b) === f.id ? "on" : ""} onClick={() => moveTo(b.id, f.id)}>
                          {f.name}
                        </button>
                      ))}
                      {folders.length === 0 && <small>{t("lb.noFoldersYet")}</small>}
                    </span>
                  )}
                </span>
                <button className="lb-icon danger" onClick={() => setConfirmId(b.id)} aria-label={t("common.delete")}>
                  <Trash2 size={15} />
                </button>
              </span>
            )}
          </div>
        ))}
      </main>

      {editor && (
        <TrainingPopup
          training={asTraining(editor.block)}
          mode="libraryEdit"
          onClose={() => setEditor(null)}
          onSave={() => setEditor(null)}
          isBlock
          onUpdateExisting={(tr) => {
            const changes = toBlock(tr, editor.block);
            return run(() => updateWorkoutBlock(tr.id, changes), (list) => list.map((x) => (x.id === tr.id ? ({ ...x, ...changes } as WorkoutBlock) : x)));
          }}
        />
      )}
    </div>
  );
}
