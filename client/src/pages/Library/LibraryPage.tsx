import { useCallback, useEffect, useMemo, useState } from "react";
import { FolderInput, Plus, Search, Star, Trash2 } from "lucide-react";
import type { Level, Folder, LibraryStat, LibraryUse, Training } from "@/shared/types";
import { createTraining, deleteTraining, getTrainings, updateTraining } from "@/api/training";
import { createFolder, deleteFolder, getFolders, updateFolder } from "@/api/folder";
import { getLibraryStats, getLibraryUses } from "@/api/library";
import TrainingPopup from "@/components/calendar/components/trainingPopup/TrainingPopup";
import { useLang } from "@/i18n/LanguageContext";
import FolderTree from "./FolderTree";
import { folderAndDescendants, folderPath, folderRows } from "./folderUtils";
import BlocksTab, { BLOCK_ALL, BLOCK_NONE } from "./BlocksTab";
import TestsTab from "./TestsTab";
import { LEVELS } from "@/shared/types";
import CoachingPlan from "@/components/coachingPlan/CoachingPlan";
import { createWorkoutBlock } from "@/api/workoutBlock";
import { BLOCKS_CHANGED, applyKind, kindFromSteps } from "@/components/calendar/components/trainingPopup/components/blockTools";
import "./LibraryPage.css";

type Sport = "" | "swim" | "bike" | "run" | "gym" | "multi";
const ALL = "__all";
const GOOD = "__good";
const NONE = "__none";
const ICON: Record<string, string> = { swim: "🏊", bike: "🚴", run: "🏃", gym: "🏋️", multi: "🏅" };

const sportOf = (t: Training): Exclude<Sport, ""> => (new Set((t.steps ?? []).map((s) => s.sport ?? t.type)).size > 1 ? "multi" : t.type);
const zonesOf = (t: Training): string => {
  const z = [...new Set((t.steps ?? []).flatMap((s) => (s.intensity ?? "").match(/Z[1-5]/gi) ?? []).map((x) => x.toUpperCase()))].sort();
  return z.length === 0 ? "" : z.length === 1 ? z[0] : `${z[0]}–${z[z.length - 1]}`;
};
const fmtDay = (iso: string) => {
  const d = new Date(iso);
  return `${d.getDate()}.${d.getMonth() + 1}`;
};

/**
 * The full library screen (wireframe library.html): folders with counts, workout cards with sport, duration,
 * zones, average rating, uses and the "successful" tag, filters, and a detail panel with the workout and the
 * history of the coach's feedback. The ratings come from the feedback the coach gives on a session's workout.
 */
export default function LibraryPage() {
  const { t } = useLang();
  const [trainings, setTrainings] = useState<Training[]>([]);
  const [folders, setFolders] = useState<Folder[]>([]);
  const [stats, setStats] = useState<Record<string, LibraryStat>>({});
  const [failed, setFailed] = useState(false);

  const [folder, setFolder] = useState(ALL);
  const [sport, setSport] = useState<Sport>("");
  const [maxMin, setMaxMin] = useState(0);
  const [level, setLevel] = useState<Level | "">("");
  const [search, setSearch] = useState("");
  const [selectedId, setSelectedId] = useState("");
  const [uses, setUses] = useState<LibraryUse[]>([]);
  const [editor, setEditor] = useState<{ training: Training; isNew: boolean } | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [moveOpen, setMoveOpen] = useState(false);
  const [dropOn, setDropOn] = useState("");
  // the "move to folder" menu closes on any click outside it
  useEffect(() => {
    if (!moveOpen) return;
    const close = (e: MouseEvent) => {
      if (!(e.target as HTMLElement).closest(".lb-move")) setMoveOpen(false);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [moveOpen]);
  useEffect(() => setMoveOpen(false), [selectedId]);
  const [tab, setTab] = useState<"workouts" | "blocks" | "tests">("workouts");
  const [blocksKey, setBlocksKey] = useState(0);
  const [blockFolder, setBlockFolder] = useState(BLOCK_ALL);

  const load = useCallback(async () => {
    try {
      const [tr, fo, st] = await Promise.all([getTrainings(), getFolders(), getLibraryStats().catch(() => [] as LibraryStat[])]);
      setTrainings(tr);
      setFolders(fo.filter((f: Folder) => f.scope !== "blocks"));
      setStats(Object.fromEntries(st.map((s) => [s.trainingId, s])));
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  const selected = trainings.find((x) => x.id === selectedId);
  useEffect(() => {
    if (!selectedId) {
      setUses([]);
      return;
    }
    let live = true;
    getLibraryUses(selectedId)
      .then((u) => live && setUses(u))
      .catch(() => live && setUses([]));
    return () => {
      live = false;
    };
  }, [selectedId]);

  const good = (x: Training) => !!stats[x.id]?.successful;
  const counts = useMemo(() => {
    const c: Record<string, number> = { [ALL]: trainings.length, [GOOD]: trainings.filter(good).length, [NONE]: 0 };
    for (const x of trainings) {
      const f = x.folderId && folders.some((fo) => fo.id === x.folderId) ? x.folderId : NONE;
      c[f] = (c[f] ?? 0) + 1;
    }
    return c;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [trainings, folders, stats]);

  const shown = useMemo(() => {
    const q = search.trim().toLowerCase();
    // a folder shows what is in it and in the folders inside it
    const inFolder = folder !== ALL && folder !== GOOD && folder !== NONE ? folderAndDescendants(folders, folder) : null;
    return trainings
      .filter((x) => {
        if (folder === GOOD && !good(x)) return false;
        if (folder !== ALL && folder !== GOOD) {
          const f = x.folderId && folders.some((fo) => fo.id === x.folderId) ? x.folderId : NONE;
          if (inFolder ? !inFolder.has(f) : f !== folder) return false;
        }
        if (sport && sportOf(x) !== sport) return false;
        if (maxMin && (x.duration ?? 0) > maxMin) return false;
        if (level && !(x.levels ?? []).includes(level)) return false;
        if (q && !`${x.title} ${x.description}`.toLowerCase().includes(q)) return false;
        return true;
      })
      .sort((a, b) => (stats[b.id]?.avgRating ?? 0) - (stats[a.id]?.avgRating ?? 0) || a.title.localeCompare(b.title));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [trainings, folders, stats, folder, sport, maxMin, level, search]);

  const blank = (): Training => ({ id: crypto.randomUUID(), title: "", description: "", type: "swim", equipment: [], steps: [], notes: "", creationDate: new Date() });

  const addFolder = async (name: string, parentId?: string) => {
    try {
      const f = await createFolder(name, undefined, parentId);
      await load();
      setFolder(f.id);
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
      if (folder === id) setFolder(ALL);
      await load();
    } catch {
      setFailed(true);
    }
  };
  /** Moves a workout to a folder (NONE = out of any folder). */
  const moveTo = async (id: string, target: string) => {
    setMoveOpen(false);
    setDropOn("");
    const tr = trainings.find((x) => x.id === id);
    if (!tr || target === ALL || target === GOOD) return;
    const current = tr.folderId && folders.some((fo) => fo.id === tr.folderId) ? tr.folderId : NONE;
    if (current === target) return;
    try {
      // null clears the folder (the folder_id column is a foreign key, so "" would fail)
      await updateTraining(id, { folderId: target === NONE ? null : target });
      load();
    } catch {
      setFailed(true);
    }
  };
  const remove = async () => {
    if (!selected) return;
    setConfirmDelete(false);
    try {
      await deleteTraining(selected.id);
      setSelectedId("");
      load();
    } catch {
      setFailed(true);
    }
  };

  const stat = selected ? stats[selected.id] : undefined;
  const fbTags = (tags: string[]) => tags.map((tg) => t(`wf.tag.${tg}`)).join(" · ");

  return (
    <div className="lb">
      <div className="lb-head">
        <h1>{t("lb.title")}</h1>
        {counts[GOOD] > 0 && <span className="lb-pill good">{counts[GOOD]} {t("lb.good")}</span>}
        <button className={`lb-chip ${tab === "workouts" ? "on" : ""}`} onClick={() => setTab("workouts")}>
          {t("lb.tabWorkouts")}
        </button>
        <button className={`lb-chip ${tab === "blocks" ? "on" : ""}`} onClick={() => setTab("blocks")}>
          {t("lb.tabBlocks")}
        </button>
        <button className={`lb-chip ${tab === "tests" ? "on" : ""}`} onClick={() => setTab("tests")}>
          {t("lb.tabTests")}
        </button>
        {tab !== "tests" && (
          <button className="lb-btn primary" onClick={() => setEditor({ training: blank(), isNew: true })}>
            <Plus size={15} /> {t("lb.add")}
          </button>
        )}
      </div>
      {tab === "blocks" && <BlocksTab key={blocksKey} folder={blockFolder} onFolderChange={setBlockFolder} />}
      {tab === "tests" && <TestsTab />}
      {tab === "workouts" && <p className="lb-sub">{t("lb.sub")}</p>}
      {tab === "workouts" && failed && <div className="lb-error">{t("board.loadFailed")}</div>}

      {tab === "workouts" && <div className="lb-body">
        <FolderTree
          folders={folders}
          topRows={[
            { id: ALL, name: t("lb.all") },
            { id: GOOD, name: t("lb.goodOnly") },
          ]}
          bottomRows={[{ id: NONE, name: t("lb.noFolder") }]}
          noDrop={[ALL, GOOD]}
          selected={folder}
          counts={counts}
          dropOn={dropOn}
          onDropOn={setDropOn}
          onSelect={setFolder}
          onDrop={(id, e) => moveTo(e.dataTransfer.getData("trainingId"), id)}
          onCreate={addFolder}
          onRename={renameFolder}
          onDelete={removeFolder}
          onMoveFolder={moveFolder}
          hint={t("lb.dragHintWorkout")}
        />

        <main className="lb-main">
          <div className="lb-filters">
            <button className={`lb-chip ${folder === GOOD ? "on" : ""}`} onClick={() => setFolder(folder === GOOD ? ALL : GOOD)}>
              {t("lb.goodOnly")}
            </button>
            <select value={sport} onChange={(e) => setSport(e.target.value as Sport)} aria-label={t("board.sport")}>
              <option value="">{t("lb.sportAll")}</option>
              <option value="swim">{t("lib.sport.swim")}</option>
              <option value="bike">{t("lib.sport.bike")}</option>
              <option value="run">{t("lib.sport.run")}</option>
              <option value="gym">{t("lib.sport.gym")}</option>
              <option value="multi">{t("lib.sport.multi")}</option>
            </select>
            <select value={maxMin} onChange={(e) => setMaxMin(Number(e.target.value))} aria-label={t("lb.duration")}>
              <option value={0}>{t("lb.durationAll")}</option>
              {[30, 45, 60, 90].map((m) => (
                <option key={m} value={m}>
                  {t("lb.durationUpTo").replace("{n}", String(m))}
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
            <label className="lb-search">
              <Search size={15} />
              <input value={search} placeholder={t("lb.search")} onChange={(e) => setSearch(e.target.value)} />
            </label>
          </div>

          {shown.length === 0 && !failed && <div className="lb-empty">{t("lb.empty")}</div>}
          {shown.map((x) => {
            const s = stats[x.id];
            const sp = sportOf(x);
            const z = zonesOf(x);
            return (
              <button
                key={x.id}
                className={`lb-card lb-drag ${selectedId === x.id ? "on" : ""}`}
                // a click opens the workout in the editor; its details (history, feedback) show beside it
                onClick={() => {
                  setSelectedId(x.id);
                  setEditor({ training: x, isNew: false });
                }}
                title={t("lb.clickToEdit")}
                draggable
                onDragStart={(e) => {
                  e.dataTransfer.setData("trainingId", x.id);
                  e.dataTransfer.effectAllowed = "move";
                }}
                onDragEnd={() => setDropOn("")}
              >
                <span className="lb-icon-sport">{ICON[sp]}</span>
                <span className="lb-card-main">
                  <b>{x.title || t("board.untitled")}</b>
                  <span className="lb-card-meta">
                    {x.duration ? `${x.duration} ${t("plan.min")} · ` : ""}
                    {(x.steps ?? []).length} {t("lb.steps")} · {t(`lib.sport.${sp}`)}
                    {z ? ` · ${z}` : ""}
                    {x.levels?.length ? ` · ${x.levels.map((l) => t(`lvl.${l}`)).join(", ")}` : ""}
                  </span>
                  {s?.successful && <span className="lb-pill good">{t("lb.goodTag")}</span>}
                </span>
                <span className="lb-card-rate">
                  {s?.avgRating ? (
                    <>
                      <b>{s.avgRating}</b>
                      <Star size={14} />
                    </>
                  ) : (
                    <b>—</b>
                  )}
                  <small>{s?.uses ? `${s.uses} ${t("lb.uses")}` : t("lb.notUsed")}</small>
                </span>
              </button>
            );
          })}
        </main>

        {selected && (
          <aside className="lb-panel">
            <div className="lb-panel-head">
              <b>{selected.title || t("board.untitled")}</b>
              <span className="lb-move">
                <button className="lb-icon" onClick={() => setMoveOpen((v) => !v)} aria-label={t("lb.moveTo")} title={t("lb.moveTo")} aria-expanded={moveOpen}>
                  <FolderInput size={16} />
                </button>
                {moveOpen && (
                  <span className="lb-move-menu" role="menu">
                    <b>{t("lb.moveTo")}</b>
                    {[...folderRows(folders).map(({ folder: f }) => ({ id: f.id, name: folderPath(folders, f.id) })), { id: NONE, name: t("lb.noFolder") }].map((f) => {
                      const cur = selected.folderId && folders.some((fo) => fo.id === selected.folderId) ? selected.folderId : NONE;
                      return (
                        <button key={f.id} role="menuitem" className={cur === f.id ? "on" : ""} onClick={() => moveTo(selected.id, f.id)}>
                          {f.name}
                        </button>
                      );
                    })}
                    {folders.length === 0 && <small>{t("lb.noFoldersYet")}</small>}
                  </span>
                )}
              </span>
              <button className="lb-icon danger" onClick={() => setConfirmDelete(true)} aria-label={t("common.delete")}>
                <Trash2 size={15} />
              </button>
            </div>
            {confirmDelete && (
              <div className="lb-confirm">
                {t("lb.deleteConfirm")}
                <button className="lb-btn danger" onClick={remove}>
                  {t("common.delete")}
                </button>
                <button className="lb-btn" onClick={() => setConfirmDelete(false)}>
                  {t("board.close")}
                </button>
              </div>
            )}
            <div className="lb-steps">
              {(selected.description || "")
                .split("\n")
                .filter((l) => l.trim())
                .map((line, i) => (
                  <div key={i}>
                    <i>{i + 1}</i>
                    <span>{line}</span>
                  </div>
                ))}
              {!selected.description?.trim() && <p className="lb-hint">{t("lb.noDescription")}</p>}
            </div>
            <CoachingPlan plan={selected} />
            {selected.notes && <p className="lb-hint">{selected.notes}</p>}
            <div className="lb-badges">
              {stat?.uses ? <span className="lb-pill good">{stat.uses} {t("lb.uses")}</span> : null}
              {stat?.avgRating ? <span className="lb-pill">{t("lb.avg")} {stat.avgRating}</span> : null}
              {zonesOf(selected) && <span className="lb-pill">{t("lb.zones")}: {zonesOf(selected)}</span>}
            </div>

            <b className="lb-sec">{t("lb.history")}</b>
            {uses.length === 0 && <p className="lb-hint">{t("lb.noHistory")}</p>}
            {uses.slice(0, 12).map((u) => (
              <div key={u.assignmentId} className="lb-use">
                <div>
                  <span className="lb-stars" aria-label={u.feedback ? `${u.feedback.rating}/5` : ""}>
                    {u.feedback ? "★".repeat(u.feedback.rating) + "☆".repeat(5 - u.feedback.rating) : "—"}
                  </span>
                  <span className="lb-pill">
                    {u.groupName || t("board.personalSession")} · {fmtDay(u.date)}
                  </span>
                </div>
                {u.feedback?.note && <p>{u.feedback.note}</p>}
                {!!u.feedback?.tags.length && <small>{fbTags(u.feedback.tags)}</small>}
              </div>
            ))}
            <p className="lb-hint">{t("lb.feedbackNote")}</p>
          </aside>
        )}
      </div>}

      {editor && (
        <TrainingPopup
          training={editor.training}
          mode={editor.isNew ? "libraryNew" : "libraryEdit"}
          onClose={() => setEditor(null)}
          onSave={async (tr) => {
            setEditor(null);
            try {
              await createTraining({ ...tr, creationDate: undefined, folderId: folder !== ALL && folder !== GOOD && folder !== NONE ? folder : tr.folderId });
              load();
            } catch {
              setFailed(true);
            }
          }}
          onSaveAsBlock={async (tr) => {
            setEditor(null);
            try {
              const kind = kindFromSteps(tr.steps);
              await createWorkoutBlock({ name: tr.title.trim() || t("lb.newBlock"), kind, sport: tr.type, steps: applyKind(tr.steps, kind), notes: tr.notes, goal: tr.goal, skills: tr.skills, emphasis: tr.emphasis, successCriteria: tr.successCriteria, levels: tr.levels, audience: tr.audience, duration: tr.duration, folderId: tab === "blocks" && blockFolder !== BLOCK_ALL && blockFolder !== BLOCK_NONE ? blockFolder : undefined });
              setBlocksKey((k) => k + 1);
              window.dispatchEvent(new Event(BLOCKS_CHANGED));
              setTab("blocks");
            } catch {
              setFailed(true);
            }
          }}
          onSaveAsNew={async (tr) => {
            setEditor(null);
            try {
              await createTraining({ ...tr, id: crypto.randomUUID(), creationDate: undefined });
              load();
            } catch {
              setFailed(true);
            }
          }}
          onUpdateExisting={async (tr) => {
            setEditor(null);
            try {
              await updateTraining(tr.id, tr);
              load();
            } catch {
              setFailed(true);
            }
          }}
        />
      )}
    </div>
  );
}
