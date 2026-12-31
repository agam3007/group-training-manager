import { useEffect, useMemo, useState } from "react";
import { ChevronLeft, ChevronRight, Clock, FlaskConical, Folder as FolderIcon, Plus, Repeat, Search } from "lucide-react";
import type { BlockKind, Folder, TestProtocol, Training, TrainingType, WorkoutBlock, WorkoutStep } from "@/shared/types";
import { useTestProtocols } from "./useTestProtocols";
import { getWorkoutBlocks } from "@/api/workoutBlock";
import { getFolders } from "@/api/folder";
import { folderAndDescendants, folderPath } from "@/pages/Library/folderUtils";
import { BLOCKS_CHANGED } from "@/components/calendar/components/trainingPopup/components/blockTools/BlockTools";
import { useLang } from "@/i18n/LanguageContext";
import { stepStats } from "./workoutParts";

/** The saved blocks, reloaded whenever a block is saved anywhere in the app. */
export function useWorkoutBlocks() {
  const [blocks, setBlocks] = useState<WorkoutBlock[]>([]);
  const [failed, setFailed] = useState(false);
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    let alive = true;
    const load = () =>
      getWorkoutBlocks()
        .then((b) => {
          if (!alive) return;
          setBlocks(b);
          setFailed(false);
          setLoaded(true);
        })
        .catch(() => alive && (setFailed(true), setLoaded(true)));
    load();
    window.addEventListener(BLOCKS_CHANGED, load);
    return () => {
      alive = false;
      window.removeEventListener(BLOCKS_CHANGED, load);
    };
  }, []);
  return { blocks, failed, loaded };
}

export const KIND_FILTERS: BlockKind[] = ["warmup", "technique", "main", "cooldown"];

/** Blocks matching a search text and a kind. */
export function filterBlocks(blocks: WorkoutBlock[], q: string, kind: BlockKind | "") {
  const text = q.trim().toLowerCase();
  return blocks.filter((b) => (!kind || b.kind === kind) && (!text || b.name.toLowerCase().includes(text)));
}

/** A small colored tag with the part / block kind. */
export function KindTag({ kind }: { kind: BlockKind }) {
  const { t } = useLang();
  return <span className={`bp-kind bp-k-${kind}`}>{t(`blk.kind.${kind}`)}</span>;
}

const ROOT = "";
type Tab = "blocks" | "workouts" | "tests";

/** Distance from the sets, and the time: the estimate the coach gave (as in the library), else what the sets say. */
function Meta({ steps, duration, other }: { steps: WorkoutStep[]; duration?: number; other?: string }) {
  const { t } = useLang();
  const { meters, minutes } = stepStats(steps);
  const time = duration || minutes;
  return (
    <small>
      {[other, meters > 0 ? `${(meters / 1000).toFixed(1)} ${t("tp.km")}` : ""].filter(Boolean).join(" · ")}
      {time > 0 && (
        <span className="bp-time" title={duration ? t("bp.estimated") : undefined}>
          <Clock size={11} /> {time} {t("plan.min")}
        </span>
      )}
    </small>
  );
}

/**
 * The library inside the session window: saved blocks (click = add to the chosen column, or drag onto any column) and
 * saved workouts (click = replace the chosen column's workout). The session's sport comes first.
 */
export function SessionLibrary({
  sport,
  target,
  trainings,
  onAddBlock,
  onUseSaved,
  onAddTest,
}: {
  sport: TrainingType;
  /** the column a click goes to */
  target: { name: string; color: string };
  trainings: Training[];
  onAddBlock: (b: WorkoutBlock) => void;
  onUseSaved: (tr: Training) => void;
  /** a test protocol: its steps join the column, which becomes a test */
  onAddTest?: (p: TestProtocol) => void;
}) {
  const { t, dir } = useLang();
  const { blocks, failed } = useWorkoutBlocks();
  const { protocols, failed: testsFailed } = useTestProtocols();
  const [tab, setTab] = useState<Tab>("blocks");
  // the library's folders: blocks and workouts each have their own
  const [folders, setFolders] = useState<Folder[]>([]);
  useEffect(() => {
    getFolders()
      .then(setFolders)
      .catch(() => setFolders([]));
  }, []);
  const blockFolders = useMemo(() => folders.filter((f) => f.scope === "blocks"), [folders]);
  const workoutFolders = useMemo(() => folders.filter((f) => !f.scope), [folders]);
  // where the coach is in each tab's folders (remembered between sessions)
  const [at, setAt] = useState<Record<Tab, string>>(() => ({ blocks: ROOT, workouts: ROOT, tests: ROOT, ...(JSON.parse(localStorage.getItem("sb_lib_at") ?? "{}") as Partial<Record<Tab, string>>) }));
  const goTo = (id: string) =>
    setAt((a) => {
      const n = { ...a, [tab]: id };
      localStorage.setItem("sb_lib_at", JSON.stringify(n));
      return n;
    });
  const [q, setQ] = useState("");
  const [kind, setKind] = useState<BlockKind | "">("");

  const shownBlocks = useMemo(() => {
    const found = filterBlocks(blocks, q, kind);
    return [...found.filter((b) => b.sport === sport), ...found.filter((b) => b.sport !== sport)];
  }, [blocks, q, kind, sport]);
  const shownWorkouts = useMemo(() => {
    const text = q.trim().toLowerCase();
    const found = trainings.filter((w) => !text || (w.title ?? "").toLowerCase().includes(text));
    return [...found.filter((w) => w.type === sport), ...found.filter((w) => w.type !== sport)];
  }, [trainings, q, sport]);

  const shownTests = useMemo(() => {
    const text = q.trim().toLowerCase();
    const found = protocols.filter((p) => !text || p.name.toLowerCase().includes(text));
    return [...found.filter((p) => p.sport === sport), ...found.filter((p) => p.sport !== sport)];
  }, [protocols, q, sport]);

  const scopeFolders = tab === "blocks" ? blockFolders : tab === "workouts" ? workoutFolders : [];
  const known = new Set(scopeFolders.map((f) => f.id));
  const cur = known.has(at[tab]) ? at[tab] : ROOT;
  const parentOf = (f: Folder) => (f.parentId && known.has(f.parentId) && f.parentId !== f.id ? f.parentId : ROOT);
  // the way from the top to the current folder
  const trail: Folder[] = [];
  for (let id = cur, guard = 0; id && guard < 50; guard++) {
    const f = scopeFolders.find((x) => x.id === id);
    if (!f) break;
    trail.unshift(f);
    id = parentOf(f);
  }
  const searching = !!q.trim();
  const Into = dir === "rtl" ? ChevronLeft : ChevronRight;

  /**
   * One folder at a time, like the library: the folders inside it (with how many items they hold, inside folders too),
   * then its own items. A search looks in every folder and says where each result is.
   */
  function browse<T>(items: T[], folderOf: (x: T) => string | undefined, item: (x: T, where?: string) => React.ReactNode) {
    const keyOf = (x: T) => {
      const id = folderOf(x);
      return id && known.has(id) ? id : ROOT;
    };
    if (searching || !scopeFolders.length) return items.map((x) => item(x, searching && keyOf(x) ? folderPath(scopeFolders, keyOf(x)) : undefined));
    const inside = scopeFolders
      .filter((f) => parentOf(f) === cur)
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((f) => {
        const ids = folderAndDescendants(scopeFolders, f.id);
        return { f, count: items.filter((x) => ids.has(keyOf(x))).length };
      })
      .filter((d) => d.count > 0);
    const here = items.filter((x) => keyOf(x) === cur);
    return (
      <>
        {inside.map(({ f, count }) => (
          <button key={f.id} className="bp-dir" onClick={() => goTo(f.id)} title={t("bp.openFolder").replace("{f}", f.name)}>
            <FolderIcon size={15} />
            <b>{f.name}</b>
            <small>{count}</small>
            <Into size={15} className="bp-dir-go" />
          </button>
        ))}
        {here.map((x) => item(x))}
        {!inside.length && !here.length && <div className="bp-empty">{t("bp.folderEmpty")}</div>}
      </>
    );
  }

  return (
    <aside className="sb-lib">
      <div className="sb-lib-tabs" role="tablist">
        <button role="tab" aria-selected={tab === "blocks"} className={tab === "blocks" ? "on" : ""} onClick={() => setTab("blocks")}>
          {t("board.blocksTab")}
        </button>
        <button role="tab" aria-selected={tab === "workouts"} className={tab === "workouts" ? "on" : ""} onClick={() => setTab("workouts")}>
          {t("board.savedTab")}
        </button>
        {onAddTest && (
          <button role="tab" aria-selected={tab === "tests"} className={tab === "tests" ? "on" : ""} onClick={() => setTab("tests")}>
            {t("tst.tab")}
          </button>
        )}
      </div>
      <div className="sb-lib-in">
        <div className="sb-target" style={{ ["--c" as string]: target.color }}>
          <i />
          {tab === "workouts" ? t("sb.clickReplaces") : t("sb.clickAdds")} <b>{target.name}</b>
        </div>
        <label className="bp-search">
          <Search size={14} />
          <input value={q} placeholder={tab === "blocks" ? t("bp.search") : tab === "tests" ? t("tst.search") : t("sb.searchWorkout")} onChange={(e) => setQ(e.target.value)} />
        </label>
        {tab === "blocks" && (
          <div className="bp-chips" role="group" aria-label={t("blk.type")}>
            <button className={kind === "" ? "on" : ""} onClick={() => setKind("")}>
              {t("blk.all")}
            </button>
            {KIND_FILTERS.map((k) => (
              <button key={k} className={kind === k ? "on" : ""} onClick={() => setKind(k)}>
                {t(`blk.kind.${k}`)}
              </button>
            ))}
          </div>
        )}
        {scopeFolders.length > 0 &&
          (searching ? (
            <div className="bp-crumbs">
              <span>{t("bp.inAllFolders")}</span>
            </div>
          ) : (
            <nav className="bp-crumbs" aria-label={t("bp.folders")}>
              <button className={cur ? "" : "on"} aria-current={cur ? undefined : "location"} onClick={() => goTo(ROOT)}>
                <FolderIcon size={12} /> {t("bp.allFolders")}
              </button>
              {trail.map((f, i) => (
                <span key={f.id} className="bp-crumb">
                  <Into size={12} />
                  <button className={i === trail.length - 1 ? "on" : ""} aria-current={i === trail.length - 1 ? "location" : undefined} onClick={() => goTo(f.id)}>
                    {f.name}
                  </button>
                </span>
              ))}
            </nav>
          ))}
        <div className="bp-list">
          {tab === "tests" ? (
            <>
              {testsFailed && <div className="bp-empty">{t("board.loadFailed")}</div>}
              {!testsFailed && protocols.length === 0 && <div className="bp-empty">{t("tst.noneHere")}</div>}
              {protocols.length > 0 && shownTests.length === 0 && <div className="bp-empty">{t("bp.noMatch")}</div>}
              {shownTests.map((p) => (
                <button key={p.id} className="bp-block" onClick={() => onAddTest?.(p)} title={t("tst.addHint")} disabled={!p.steps.length}>
                  <span className="bp-test">🧪</span>
                  <span className="bp-text">
                    <b>{p.name}</b>
                    <Meta steps={p.steps} other={[p.sport !== sport ? t(`lib.sport.${p.sport}`) : "", p.results.map((r) => r.name).join(" + "), !p.steps.length ? t("tst.toComplete") : ""].filter(Boolean).join(" · ")} />
                  </span>
                  <FlaskConical size={14} className="bp-grip" />
                </button>
              ))}
            </>
          ) : tab === "blocks" ? (
            <>
              {failed && <div className="bp-empty">{t("board.loadFailed")}</div>}
              {!failed && blocks.length === 0 && <div className="bp-empty">{t("bp.empty")}</div>}
              {!failed && blocks.length > 0 && shownBlocks.length === 0 && <div className="bp-empty">{t("bp.noMatch")}</div>}
              {shownBlocks.length > 0 && browse(shownBlocks, (b) => b.folderId, (b, where) => (
                <button
                  key={b.id}
                  className="bp-block"
                  draggable
                  onDragStart={(e) => {
                    e.dataTransfer.effectAllowed = "copy";
                    e.dataTransfer.setData("blockId", b.id);
                    e.dataTransfer.setData("block", JSON.stringify(b));
                  }}
                  onClick={() => onAddBlock(b)}
                  title={t("sb.blockHint")}
                >
                  <KindTag kind={b.kind} />
                  <span className="bp-text">
                    <b>{b.name}</b>
                    <Meta steps={b.steps} duration={b.duration} other={b.sport !== sport ? t(`lib.sport.${b.sport}`) : ""} />
                    {where && <small className="bp-where">{where}</small>}
                  </span>
                  <Plus size={15} className="bp-grip" />
                </button>
              ))}
            </>
          ) : (
            <>
              {trainings.length === 0 && <div className="bp-empty">{t("sb.noWorkouts")}</div>}
              {trainings.length > 0 && shownWorkouts.length === 0 && <div className="bp-empty">{t("bp.noMatch")}</div>}
              {shownWorkouts.length > 0 && browse(shownWorkouts, (w) => w.folderId, (w, where) => (
                <button
                  key={w.id}
                  className="bp-block"
                  draggable
                  onDragStart={(e) => {
                    e.dataTransfer.effectAllowed = "copy";
                    e.dataTransfer.setData("trainingId", w.id);
                    e.dataTransfer.setData("training", JSON.stringify(w));
                  }}
                  onClick={() => onUseSaved(w)}
                  title={t("sb.workoutHint")}
                >
                  <span className="bp-text">
                    <b>{w.title || t("board.untitled")}</b>
                    <Meta steps={w.steps ?? []} duration={w.duration} other={w.type !== sport ? t(`lib.sport.${w.type}`) : ""} />
                    {where && <small className="bp-where">{where}</small>}
                  </span>
                  <Repeat size={14} className="bp-grip" />
                </button>
              ))}
            </>
          )}
        </div>
      </div>
    </aside>
  );
}
