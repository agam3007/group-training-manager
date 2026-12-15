import { useState } from "react";
import { ArrowLeft, ArrowRight, X } from "lucide-react";
import type { Division, Group, LevelTrial, SessionOccurrence, SessionSplit, SplitMove } from "@/shared/types";
import { saveSessionSplit } from "@/api/sessions";
import { updateGroup } from "@/api/group";
import { useLang } from "@/i18n/LanguageContext";
import { subgroupOf, SUBGROUP_COLORS } from "./splitUtils";
import { toDateInput } from "./boardUtils";
import { AwayList } from "./AttendToday";
import { useAttend } from "./useAttend";

type For = "once" | "permanent" | "trial";

interface Props {
  occ: SessionOccurrence;
  /** the board's sessions of the week (a one-time move to another session) */
  weekSessions?: SessionOccurrence[];
  group: Group;
  division: Division;
  split: SessionSplit | undefined;
  members: string[];
  nameOf: (id: string) => string;
  /** the level the dialog opens on (its people are scrolled into view) */
  focus?: string;
  /** runs a save in the builder's queue (the split is one document on the server) */
  run: (job: () => Promise<void>) => void;
  setSplit: (s: SessionSplit) => void;
  onGroupChanged: () => void;
  onClose: () => void;
}

const NONE = "";
const inDays = (n: number) => {
  const d = new Date();
  d.setDate(d.getDate() + n);
  return toDateInput(d);
};
const fmtDay = (iso: string) => {
  const d = new Date(iso);
  return `${d.getDate()}.${d.getMonth() + 1}`;
};

/**
 * Who is in which level, as two lists side by side: pick a level on each side, tick athletes and move them across with
 * the arrows. How long the move is for is chosen below: this session only (a move on the session), permanently (the
 * group's assignment), or on trial until a date (the group's assignment, remembered with the level they came from so the
 * coach can keep it or send them back).
 */
export default function LevelsDialog({ occ, weekSessions, group, division, split, members: allMembers, nameOf, focus, run, setSplit, onGroupChanged, onClose }: Props) {
  const { t, dir } = useLang();
  // only the athletes expected today are split; the others are listed below
  const attend = useAttend({ occ, group, split, weekSessions, run, setSplit, onGroupChanged });
  const members = allMembers.filter(attend.here);
  const away = allMembers.filter((id) => !attend.here(id)).sort((a, b) => nameOf(a).localeCompare(nameOf(b)));
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [howLong, setHowLong] = useState<For>("once");
  const [until, setUntil] = useState(inDays(14));
  const today = toDateInput(new Date());

  const levels = [
    ...division.subgroups.map((s, i) => ({ id: s.id, name: s.name, color: s.color ?? SUBGROUP_COLORS[i % SUBGROUP_COLORS.length] })),
    { id: NONE, name: t("sb.noLevel"), color: "var(--text-faint)" },
  ];
  const peopleIn = (levelId: string) => members.filter((a) => (subgroupOf(division, split, a)?.id ?? NONE) === levelId);
  // the two sides: the level asked for (or the first) and the next one
  const firstId = focus !== undefined && levels.some((l) => l.id === focus) ? focus : (levels[0]?.id ?? NONE);
  const [side, setSide] = useState<[string, string]>(() => [firstId, levels.find((l) => l.id !== firstId)?.id ?? NONE]);
  const pickSide = (i: 0 | 1, id: string) =>
    setSide((s) => {
      const next: [string, string] = [...s];
      // the same level on both sides: they swap
      if (s[1 - i] === id) next[1 - i] = s[i];
      next[i] = id;
      return next;
    });

  const levelName = (id: string) => (id ? (division.subgroups.find((s) => s.id === id)?.name ?? "?") : t("sb.noLevel"));
  const movedToday = (id: string) => split?.moves.find((m) => m.athleteId === id && m.divisionId === division.id);
  const trialOf = (id: string): LevelTrial | undefined => division.trials?.[id];

  const toggle = (ids: string[], on: boolean) =>
    setPicked((p) => {
      const n = new Set(p);
      for (const id of ids) if (on) n.add(id);
      else n.delete(id);
      return n;
    });

  // ---- saving ----
  const saveMoves = async (moves: SplitMove[]) => setSplit(await saveSessionSplit(occ.id, { moves }));
  const saveDivision = async (change: (d: Division) => Division) => {
    const divisions = (group.divisions ?? []).map((d) => (d.id === division.id ? change(d) : d));
    const saved = await updateGroup(group.id, { divisions });
    if (!saved?.id) throw new Error("save failed");
    onGroupChanged();
  };
  /** the standing level changes: assignments (+ trials) of the group; this session follows it */
  const standing = (ids: string[], subId: string, trial?: string) =>
    run(async () => {
      await saveDivision((d) => {
        const assignments = { ...d.assignments };
        const trials = { ...(d.trials ?? {}) };
        for (const id of ids) {
          const prev = trials[id]?.prev ?? d.assignments[id] ?? NONE;
          if (subId) assignments[id] = subId;
          else delete assignments[id];
          if (trial && subId !== prev) trials[id] = { until: trial, prev };
          else delete trials[id];
        }
        return { ...d, assignments, trials: Object.keys(trials).length ? trials : undefined };
      });
      const rest = (split?.moves ?? []).filter((m) => !(m.divisionId === division.id && ids.includes(m.athleteId)));
      if (rest.length !== (split?.moves ?? []).length) await saveMoves(rest);
    });

  /** the ticked athletes of one side go to the other side's level */
  const moveAcross = (from: 0 | 1) => {
    const to = side[1 - from];
    const ids = peopleIn(side[from]).filter((id) => picked.has(id));
    if (!ids.length || (howLong === "trial" && !until)) return;
    if (howLong === "once") {
      const others = (split?.moves ?? []).filter((m) => !(m.divisionId === division.id && ids.includes(m.athleteId)));
      const added = ids.filter((id) => (division.assignments[id] ?? NONE) !== to).map((athleteId) => ({ athleteId, divisionId: division.id, subgroupId: to || null }));
      run(() => saveMoves([...others, ...added]));
    } else standing(ids, to, howLong === "trial" ? until : undefined);
    toggle(ids, false);
  };
  const undoToday = (id: string) => run(() => saveMoves((split?.moves ?? []).filter((m) => !(m.athleteId === id && m.divisionId === division.id))));
  const keepToday = (id: string) => {
    const m = movedToday(id);
    if (m) standing([id], m.subgroupId ?? NONE);
  };
  const keepTrial = (id: string) => standing([id], division.assignments[id] ?? NONE);
  const endTrial = (id: string) => standing([id], trialOf(id)?.prev ?? NONE);

  const row = (id: string) => {
    const today_ = movedToday(id);
    const trial = trialOf(id);
    const ended = trial && trial.until < today;
    return (
      <div key={id} className={`lv-row${picked.has(id) ? " on" : ""}`}>
        <label>
          <input type="checkbox" checked={picked.has(id)} onChange={(e) => toggle([id], e.target.checked)} />
          <span>{nameOf(id)}</span>
        </label>
        {attend.tag(id)}
        {attend.daysButton(id)}
        {today_ && (
          <span className="lv-tag today" title={t("lv.fromLevel").replace("{l}", levelName(division.assignments[id] ?? NONE))}>
            {t("sp.thisSessionOnly")}
          </span>
        )}
        {!today_ && trial && (
          <span className={`lv-tag trial${ended ? " ended" : ""}`} title={t("lv.fromLevel").replace("{l}", levelName(trial.prev))}>
            {ended ? t("lv.trialEnded") : t("lv.trialUntil").replace("{d}", fmtDay(trial.until))}
          </span>
        )}
        {(today_ || trial) && (
          <span className="lv-acts">
            {today_ ? (
              <>
                <button className="bd-link" onClick={() => keepToday(id)}>
                  {t("sp.makePermanent")}
                </button>
                <button className="bd-link" onClick={() => undoToday(id)}>
                  {t("lv.undo")}
                </button>
              </>
            ) : (
              <>
                <button className="bd-link" onClick={() => keepTrial(id)}>
                  {t("lv.keep")}
                </button>
                <button className="bd-link" onClick={() => endTrial(id)}>
                  {t("lv.sendBack").replace("{l}", levelName(trial!.prev))}
                </button>
              </>
            )}
          </span>
        )}
      </div>
    );
  };

  const pane = (i: 0 | 1) => {
    const lv = levels.find((l) => l.id === side[i]) ?? levels[0];
    const people = peopleIn(lv.id);
    const all = people.length > 0 && people.every((id) => picked.has(id));
    return (
      <section className="lv-pane" style={{ ["--c" as string]: lv.color }}>
        <div className="lv-pane-h">
          <input type="checkbox" checked={all} disabled={!people.length} onChange={(e) => toggle(people, e.target.checked)} aria-label={t("lv.pickAll")} title={t("lv.pickAll")} />
          <select value={lv.id} onChange={(e) => pickSide(i, e.target.value)} aria-label={t("lv.level")}>
            {levels.map((l) => (
              <option key={l.id || "none"} value={l.id}>
                {l.name}
              </option>
            ))}
          </select>
          <small>{people.length}</small>
        </div>
        <div className="lv-pane-list">{people.length ? people.map(row) : <div className="lv-empty">{t("lv.empty")}</div>}</div>
      </section>
    );
  };

  // the first side sits on the reading start (right in Hebrew): the arrow from it points toward the end
  const ToEnd = dir === "rtl" ? ArrowLeft : ArrowRight;
  const ToStart = dir === "rtl" ? ArrowRight : ArrowLeft;
  const countOn = (i: 0 | 1) => peopleIn(side[i]).filter((id) => picked.has(id)).length;

  return (
    <div className="lv-overlay" onMouseDown={onClose}>
      <div className="lv-dialog" role="dialog" aria-modal="true" aria-label={t("lv.title")} onMouseDown={(e) => e.stopPropagation()}>
        <div className="lv-head">
          <b>{t("lv.title")}</b>
          <small>{division.name}</small>
          <button className="bd-icon-btn" onClick={onClose} aria-label={t("board.close")}>
            <X size={16} />
          </button>
        </div>

        <div className="lv-split">
          {pane(0)}
          <div className="lv-arrows">
            <button className="bd-btn" disabled={!countOn(0)} onClick={() => moveAcross(0)} title={t("lv.moveTo") + " " + levelName(side[1])} aria-label={t("lv.moveTo") + " " + levelName(side[1])}>
              <ToEnd size={16} />
              {countOn(0) > 0 && <small>{countOn(0)}</small>}
            </button>
            <button className="bd-btn" disabled={!countOn(1)} onClick={() => moveAcross(1)} title={t("lv.moveTo") + " " + levelName(side[0])} aria-label={t("lv.moveTo") + " " + levelName(side[0])}>
              <ToStart size={16} />
              {countOn(1) > 0 && <small>{countOn(1)}</small>}
            </button>
          </div>
          {pane(1)}
        </div>
        <AwayList ids={away} nameOf={nameOf} attend={{ ...attend, group }} />

        <div className="lv-foot">
          <div className="lv-line lv-for" role="radiogroup" aria-label={t("lv.for")}>
            <span>{t("lv.for")}:</span>
            {(["once", "permanent", "trial"] as For[]).map((f) => (
              <label key={f} className={howLong === f ? "on" : ""}>
                <input type="radio" checked={howLong === f} onChange={() => setHowLong(f)} />
                {t(`lv.for.${f}`)}
              </label>
            ))}
            {howLong === "trial" && (
              <label className="lv-until">
                {t("lv.until")}
                <input type="date" min={today} value={until} onChange={(e) => setUntil(e.target.value)} />
              </label>
            )}
          </div>
          <small>{t(`lv.for.${howLong}.hint`).replace("{d}", fmtDay(occ.startTime))}</small>
        </div>
      </div>
    </div>
  );
}
