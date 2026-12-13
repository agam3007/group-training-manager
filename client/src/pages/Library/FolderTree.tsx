import { useState } from "react";
import { ChevronDown, ChevronLeft, Folder as FolderIcon, FolderPlus, Pencil, Trash2 } from "lucide-react";
import type { Folder } from "@/shared/types";
import { useLang } from "@/i18n/LanguageContext";
import { folderAndDescendants, folderRows } from "./folderUtils";

export interface PlainRow {
  id: string;
  name: string;
}

interface Props {
  folders: Folder[];
  /** rows shown above / below the folders (All, No folder...) */
  topRows?: PlainRow[];
  bottomRows?: PlainRow[];
  /** ids that cannot receive a drop (All, Successful) */
  noDrop?: string[];
  selected: string;
  /** items directly in each folder (the tree adds the subfolders' items to a parent's count) */
  counts: Record<string, number>;
  dropOn: string;
  onDropOn: (id: string) => void;
  onSelect: (id: string) => void;
  /** an item (or nothing) was dropped on a row */
  onDrop: (id: string, e: React.DragEvent) => void;
  onCreate: (name: string, parentId?: string) => Promise<void>;
  onRename: (id: string, name: string) => Promise<void>;
  /** folders inside it move up a level, workouts / blocks inside it end up without a folder */
  onDelete: (id: string) => Promise<void>;
  /** a folder was dragged onto another folder (parentId set) or onto the title (top level) */
  onMoveFolder: (id: string, parentId?: string) => Promise<void>;
  hint: string;
}

/** The folder sidebar of the library: folders inside folders, each parent opens and closes, "+" on a row adds a subfolder. */
export default function FolderTree({ folders, topRows = [], bottomRows = [], noDrop = [], selected, counts, dropOn, onDropOn, onSelect, onDrop, onCreate, onRename, onDelete, onMoveFolder, hint }: Props) {
  const { t } = useLang();
  const [closed, setClosed] = useState<Set<string>>(new Set());
  // where the new-folder input is shown: "" = top level, an id = inside that folder, null = hidden
  const [adding, setAdding] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [renaming, setRenaming] = useState<{ id: string; name: string } | null>(null);
  const [confirmId, setConfirmId] = useState("");

  const rows = folderRows(folders, new Set(folders.filter((f) => !closed.has(f.id)).map((f) => f.id)));

  const total = (id: string) => {
    let n = 0;
    for (const x of folderAndDescendants(folders, id)) n += counts[x] ?? 0;
    return n;
  };

  const startAdd = (parent: string) => {
    setName("");
    setAdding(parent);
    if (parent) setClosed((c) => new Set([...c].filter((x) => x !== parent))); // show the new subfolder
  };
  const submit = async () => {
    const value = name.trim();
    const parent = adding ?? "";
    setAdding(null);
    if (value) await onCreate(value, parent || undefined);
  };
  const toggle = (id: string) =>
    setClosed((c) => {
      const next = new Set(c);
      if (!next.delete(id)) next.add(id);
      return next;
    });

  const submitRename = async () => {
    const r = renaming;
    setRenaming(null);
    const current = folders.find((f) => f.id === r?.id)?.name;
    if (r && r.name.trim() && r.name.trim() !== current) await onRename(r.id, r.name.trim());
  };

  /** a dragged folder goes to `target` (top level when ""); not into itself, its own subfolders, or where it already is */
  const moveFolder = async (dragged: string, target: string) => {
    const f = folders.find((x) => x.id === dragged);
    if (!f || (f.parentId ?? "") === target || folderAndDescendants(folders, dragged).has(target)) return;
    await onMoveFolder(dragged, target || undefined);
  };

  const dropProps = (id: string) =>
    noDrop.includes(id)
      ? {}
      : {
          onDragOver: (e: React.DragEvent) => {
            e.preventDefault();
            onDropOn(id);
          },
          onDragLeave: () => onDropOn(""),
          onDrop: (e: React.DragEvent) => {
            e.preventDefault();
            onDropOn("");
            const dragged = e.dataTransfer.getData("folderId");
            if (dragged) moveFolder(dragged, id);
            else onDrop(id, e);
          },
        };

  const input = (depth: number) => (
    <input
      className="lb-input"
      style={{ marginInlineStart: depth * 14 }}
      autoFocus
      value={name}
      placeholder={t("lb.folderName")}
      onChange={(e) => setName(e.target.value)}
      onBlur={submit}
      onKeyDown={(e) => {
        if (e.key === "Enter") submit();
        if (e.key === "Escape") setAdding(null);
      }}
    />
  );

  const plain = (r: PlainRow) => (
    <button key={r.id} className={`lb-folder ${selected === r.id ? "on" : ""} ${dropOn === r.id ? "drop" : ""}`} onClick={() => onSelect(r.id)} {...dropProps(r.id)}>
      <FolderIcon size={15} />
      <span>{r.name}</span>
      <i>{counts[r.id] ?? 0}</i>
    </button>
  );

  return (
    <aside className="lb-folders">
      <div
        className={`lb-folders-head ${dropOn === "__top" ? "drop" : ""}`}
        onDragOver={(e) => {
          e.preventDefault();
          onDropOn("__top");
        }}
        onDragLeave={() => onDropOn("")}
        onDrop={(e) => {
          e.preventDefault();
          onDropOn("");
          const dragged = e.dataTransfer.getData("folderId");
          if (dragged) moveFolder(dragged, "");
        }}
        title={t("lb.dropTop")}
      >
        <b>{t("lb.folders")}</b>
        <button className="lb-icon" onClick={() => startAdd("")} aria-label={t("lb.newFolder")} title={t("lb.newFolder")}>
          <FolderPlus size={16} />
        </button>
      </div>

      {topRows.map(plain)}

      {rows.map(({ folder: f, depth, hasChildren }) => {
        const isClosed = closed.has(f.id);
        return (
          <div key={f.id} className="lb-tree-row" style={{ paddingInlineStart: depth * 14 }}>
            <button
              className={`lb-twisty${hasChildren ? "" : " hide"}`}
              onClick={() => toggle(f.id)}
              aria-label={isClosed ? t("lb.expand") : t("lb.collapse")}
              aria-expanded={!isClosed}
              tabIndex={hasChildren ? 0 : -1}
            >
              {isClosed ? <ChevronLeft size={14} className="lb-twisty-closed" /> : <ChevronDown size={14} />}
            </button>
            {renaming?.id === f.id ? (
              <input
                className="lb-input"
                style={{ flex: 1, minWidth: 0 }}
                autoFocus
                value={renaming.name}
                onChange={(e) => setRenaming({ id: f.id, name: e.target.value })}
                onBlur={submitRename}
                onKeyDown={(e) => {
                  if (e.key === "Enter") submitRename();
                  if (e.key === "Escape") setRenaming(null);
                }}
              />
            ) : (
              <button
                className={`lb-folder ${selected === f.id ? "on" : ""} ${dropOn === f.id ? "drop" : ""}`}
                onClick={() => onSelect(f.id)}
                draggable
                onDragStart={(e) => {
                  e.dataTransfer.setData("folderId", f.id);
                  e.dataTransfer.effectAllowed = "move";
                }}
                onDragEnd={() => onDropOn("")}
                {...dropProps(f.id)}
              >
                <FolderIcon size={15} />
                <span>{f.name}</span>
                <i>{total(f.id)}</i>
              </button>
            )}
            <span className="lb-row-actions">
              <button className="lb-icon" onClick={() => startAdd(f.id)} aria-label={t("lb.newSubfolder")} title={t("lb.newSubfolder")}>
                <FolderPlus size={14} />
              </button>
              <button className="lb-icon" onClick={() => setRenaming({ id: f.id, name: f.name })} aria-label={t("lb.renameFolder")} title={t("lb.renameFolder")}>
                <Pencil size={14} />
              </button>
              <button className="lb-icon danger" onClick={() => setConfirmId(f.id)} aria-label={t("lb.deleteFolder")} title={t("lb.deleteFolder")}>
                <Trash2 size={14} />
              </button>
            </span>
            {confirmId === f.id && (
              <div className="lb-confirm lb-tree-input">
                {t("lb.deleteFolderConfirm")}
                <button
                  className="lb-btn danger"
                  onClick={async () => {
                    setConfirmId("");
                    await onDelete(f.id);
                  }}
                >
                  {t("common.delete")}
                </button>
                <button className="lb-btn" onClick={() => setConfirmId("")}>
                  {t("board.close")}
                </button>
              </div>
            )}
            {adding === f.id && <div className="lb-tree-input">{input(0)}</div>}
          </div>
        );
      })}

      {bottomRows.map(plain)}
      {adding === "" && input(0)}
      <p className="lb-hint lb-drag-hint">{hint}</p>
    </aside>
  );
}
