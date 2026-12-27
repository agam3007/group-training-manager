import type { TrainingSnapshot } from "@/shared/types";
import { blockPreviewText } from "@/components/calendar/components/trainingPopup/components/blockTools/BlockTools";
import { useLang } from "@/i18n/LanguageContext";
import { partsStats, toParts, type WorkoutPart } from "./workoutParts";

type Line = { text: string; key: string; mark?: "cut" | "add" };
type Section = { label: string; lines: Line[] };

const norm = (s: string) => s.trim().replace(/\s+/g, " ").toLowerCase();

/** A workout as its parts, each one a label and its text lines. */
function sectionsOf(w: TrainingSnapshot | undefined, label: (p: WorkoutPart) => string): Section[] {
  return toParts(w?.steps ?? []).map((p) => ({
    label: label(p),
    lines: blockPreviewText(p.steps)
      .split("\n")
      .filter((l) => l.trim())
      .map((text) => ({ text, key: norm(text) })),
  }));
}

/**
 * Marks the lines that are not in the other workout (longest common sequence of lines, so a line written twice
 * counts twice): planned lines not done = "cut", lines done that were not planned = "add".
 */
function markDiff(planned: Section[], done: Section[]) {
  const a = planned.flatMap((s) => s.lines);
  const b = done.flatMap((s) => s.lines);
  const n = a.length;
  const m = b.length;
  const len: number[][] = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--)
    for (let j = m - 1; j >= 0; j--) len[i][j] = a[i].key === b[j].key ? len[i + 1][j + 1] + 1 : Math.max(len[i + 1][j], len[i][j + 1]);
  const keepA = new Set<number>();
  const keepB = new Set<number>();
  for (let i = 0, j = 0; i < n && j < m; ) {
    if (a[i].key === b[j].key) {
      keepA.add(i++);
      keepB.add(j++);
    } else if (len[i + 1][j] >= len[i][j + 1]) i++;
    else j++;
  }
  a.forEach((l, i) => !keepA.has(i) && (l.mark = "cut"));
  b.forEach((l, j) => !keepB.has(j) && (l.mark = "add"));
}

/** "-0.4 km · +10 min": how much the done workout differs from the planned one */
function deltaText(p: { meters: number; minutes: number }, d: { meters: number; minutes: number }, km: string, min: string): string {
  const sign = (v: number) => (v > 0 ? "+" : "−");
  const dm = d.meters - p.meters;
  const dt = d.minutes - p.minutes;
  return [dm ? `${sign(dm)}${(Math.abs(dm) / 1000).toFixed(1)} ${km}` : "", dt ? `${sign(dt)}${Math.abs(dt)} ${min}` : ""].filter(Boolean).join(" · ");
}

/**
 * The planned workout next to the one actually done (feedback "with changes"): what was cut is struck out on the
 * planned side, what was added or changed is marked on the done side.
 */
export default function PlannedVsDone({ planned, done }: { planned?: TrainingSnapshot; done: TrainingSnapshot }) {
  const { t } = useLang();
  const label = (p: WorkoutPart) => p.name || t(`blk.kind.${p.kind}`);
  const a = sectionsOf(planned, label);
  const b = sectionsOf(done, label);
  markDiff(a, b);

  const km = t("tp.km");
  const min = t("plan.min");
  const pStats = partsStats(toParts(planned?.steps ?? []));
  const dStats = partsStats(toParts(done.steps ?? []));
  const statsOf = (s: { meters: number; minutes: number }) =>
    [s.meters > 0 ? `${(s.meters / 1000).toFixed(1)} ${km}` : "", s.minutes > 0 ? `${s.minutes} ${min}` : ""].filter(Boolean).join(" · ");
  const delta = deltaText(pStats, dStats, km, min);
  const same = a.flatMap((s) => s.lines).every((l) => !l.mark) && b.flatMap((s) => s.lines).every((l) => !l.mark);

  const column = (kind: "planned" | "done", w: TrainingSnapshot | undefined, sections: Section[], stats: string) => (
    <div className={`pvd-col pvd-${kind}`}>
      <div className="pvd-head">
        <b>{t(`pvd.${kind}`)}</b>
        <span className="pvd-title">{w ? w.title || t("board.untitled") : t("board.noPlan")}</span>
        {stats && <small dir="auto">{stats}</small>}
      </div>
      {sections.length === 0 ? (
        <div className="pvd-empty">{t("pvd.empty")}</div>
      ) : (
        sections.map((s, i) => (
          <div key={i} className="pvd-part">
            <div className="pvd-part-name">{s.label}</div>
            {s.lines.map((l, j) => (
              <div key={j} className={`pvd-line${l.mark ? ` ${l.mark}` : ""}`} dir="auto">
                {l.text}
              </div>
            ))}
          </div>
        ))
      )}
    </div>
  );

  return (
    <div className="pvd">
      <div className="pvd-cols">
        {column("planned", planned, a, statsOf(pStats))}
        {column("done", done, b, statsOf(dStats))}
      </div>
      <div className="pvd-foot">
        {same ? (
          <span>{t("pvd.same")}</span>
        ) : (
          <>
            <span className="pvd-key cut">{t("pvd.cut")}</span>
            <span className="pvd-key add">{t("pvd.add")}</span>
            {delta && (
              <span className="pvd-delta" dir="auto">
                {t("pvd.delta")} {delta}
              </span>
            )}
          </>
        )}
      </div>
    </div>
  );
}
