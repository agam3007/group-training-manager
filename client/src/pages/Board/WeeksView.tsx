import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Search, X } from "lucide-react";
import type { Group, ProgramWeekMark, SessionOccurrence } from "@/shared/types";
import { getSessionsRange } from "@/api/sessions";
import { getProgramWeeks } from "@/api/program";
import { getLoadMethod } from "@/load/loadEngine";
import { useLang } from "@/i18n/LanguageContext";
import { DEFAULT_GROUP_COLOR, SPORT_ICON, addDays, isoWeek, sameDay, shownTraining, toDateInput, whenText } from "./boardUtils";
import { feedbackTone } from "./SessionFeedback";
import SportMark from "./SportMark";
import { workoutLabel, type WorkoutPart } from "./workoutParts";
import { fmtLoad, loadRatio, prevWeeks, ratioTone, weekSums, type LoadAthlete } from "./loadCalc";
import "./WeeksView.css";

const CHUNK = 4; // weeks added when the list reaches its top or bottom
const BACK = 4; // weeks shown before the board's week at the start
const AHEAD = 1; // and after it

// words that say nothing about the workout
const STOP = new Set(["של", "עם", "את", "על", "או", "גם", "אחרי", "לפני", "כל", "בין", "קל", "קלה", "דק", "דק׳", "שנ׳", "ק״מ", "and", "with", "the", "min"]);

/** the words of a label worth marking: letters only, 3+ characters */
const wordsOf = (text: string) =>
  text
    .split(/[\s·,.+\-–/()×*:]+/)
    .map((w) => w.trim())
    .filter((w) => w.length >= 3 && !/\d/.test(w) && !STOP.has(w));

interface Props {
  /** the board's week: where the list opens, and the row marked as the board's */
  weekStart: Date;
  athleteId: string;
  athlete?: LoadAthlete;
  /** the chosen group / athlete: their season plan's phase and deloads on the rows */
  owner?: { type: "group" | "athlete"; id: string };
  /** the board's filters (group, sport, staff) */
  shown: (s: SessionOccurrence) => boolean;
  groups: Group[];
  /** a group is chosen: the sessions do not need its name */
  groupChosen: boolean;
  /** changes when the board reloads (a session saved / copied / moved): the loaded weeks follow */
  refreshKey: unknown;
  onOpen: (occ: SessionOccurrence) => void;
  onGoWeek: (sunday: Date) => void;
  /** a session dropped on a day: a copy of it there, at the same hour */
  onCopy: (occ: SessionOccurrence, start: Date, end: Date) => void;
}

/**
 * Many weeks at once (her request 2026-12-27): a row per week, a column per day, so the same day of different weeks
 * sits in one column (hills on Monday, stairs the Monday before). Scrolls without end both ways, marks the sessions
 * that have a word, shows each week's load against the 4 before it, and copies a dragged session to another day.
 */
export default function WeeksView({ weekStart, athleteId, athlete, owner, shown, groups, groupChosen, refreshKey, onOpen, onGoWeek, onCopy }: Props) {
  const { t } = useLang();
  const scrollRef = useRef<HTMLDivElement>(null);
  const topRef = useRef<HTMLDivElement>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  // the weeks shown: [from, to) by Sundays; the data also covers the 4 weeks before `from` (the first rows' ratio)
  const [range, setRange] = useState(() => ({ from: addDays(weekStart, -7 * BACK), to: addDays(weekStart, 7 * (AHEAD + 1)) }));
  const [data, setData] = useState<SessionOccurrence[]>([]);
  const [loading, setLoading] = useState(true);
  const busy = useRef(false);
  const [q, setQ] = useState("");
  const dragged = useRef<SessionOccurrence | null>(null);
  const [overDay, setOverDay] = useState<string | null>(null);
  // keeps the rows in place when weeks are added above them
  const keepScroll = useRef<number | null>(null);
  // the board remounts this view when its week changes, so it opens around that week
  const centerOn = useRef<Date | null>(weekStart);

  const fetchRange = useCallback(
    (from: Date, to: Date) => getSessionsRange(from, to, { athleteId: athleteId || undefined }).then((l) => l.filter((s) => !s.postponedOut)),
    [athleteId]
  );
  const merge = (a: SessionOccurrence[], b: SessionOccurrence[]) => {
    const m = new Map(a.map((s) => [s.id, s]));
    for (const s of b) m.set(s.id, s);
    return [...m.values()];
  };

  // the weeks loaded so far, for a reload; `tick` re-checks the list's ends after every load
  const rangeRef = useRef(range);
  useEffect(() => {
    rangeRef.current = range;
  }, [range]);
  const [tick, setTick] = useState(0);

  // reload everything shown: on a new athlete, or after the board saved something (weeks added by scrolling load their own part)
  useEffect(() => {
    let live = true;
    busy.current = true;
    const { from, to } = rangeRef.current;
    fetchRange(addDays(from, -7 * 4), to)
      .then((l) => live && setData(l))
      .catch(() => live && setData([]))
      .finally(() => {
        busy.current = false;
        if (!live) return;
        setLoading(false);
        setTick((n) => n + 1);
      });
    return () => {
      live = false;
    };
  }, [refreshKey, fetchRange]);

  const more = useCallback(
    async (dir: "up" | "down") => {
      if (busy.current) return;
      busy.current = true;
      try {
        if (dir === "up") {
          const from = addDays(range.from, -7 * CHUNK);
          const list = await fetchRange(addDays(from, -7 * 4), addDays(range.from, -7 * 4));
          keepScroll.current = scrollRef.current ? scrollRef.current.scrollHeight - scrollRef.current.scrollTop : null;
          setData((d) => merge(d, list));
          setRange((r) => ({ ...r, from }));
        } else {
          const to = addDays(range.to, 7 * CHUNK);
          const list = await fetchRange(range.to, to);
          setData((d) => merge(d, list));
          setRange((r) => ({ ...r, to }));
        }
      } finally {
        busy.current = false;
        setTick((n) => n + 1);
      }
    },
    [range, fetchRange]
  );

  // the season plan of the chosen group / athlete: phase and deload per week (by the Monday in the middle of the row)
  const [marks, setMarks] = useState<Map<string, ProgramWeekMark[]>>(new Map());
  const ownerType = owner?.type;
  const ownerId = owner?.id;
  useEffect(() => {
    if (!ownerType || !ownerId) return;
    let live = true;
    getProgramWeeks(ownerType, ownerId, toDateInput(range.from), toDateInput(range.to))
      .then((list) => {
        if (!live) return;
        const m = new Map<string, ProgramWeekMark[]>();
        for (const x of list) m.set(x.monday, [...(m.get(x.monday) ?? []), x]);
        setMarks(m);
      })
      .catch(() => live && setMarks(new Map())); // optional: the view works without a plan
    return () => {
      live = false;
    };
  }, [ownerType, ownerId, range.from, range.to]);
  const marksOf = (w: Date) => {
    if (!ownerId) return [];
    const mid = addDays(w, 3); // a row that straddles two plan weeks counts for its middle
    return marks.get(toDateInput(addDays(mid, -((mid.getDay() + 6) % 7)))) ?? [];
  };

  // the list's ends: more weeks when one comes into view
  useEffect(() => {
    const root = scrollRef.current;
    if (!root || loading) return;
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (!e.isIntersecting) continue;
          more(e.target === topRef.current ? "up" : "down");
        }
      },
      { root, rootMargin: "200px 0px" }
    );
    if (topRef.current) io.observe(topRef.current);
    if (bottomRef.current) io.observe(bottomRef.current);
    return () => io.disconnect();
  }, [more, loading, tick]);

  // after weeks were added above: the same rows stay under the eye; after a jump: the board's week in the middle
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el || loading) return;
    if (keepScroll.current !== null) {
      el.scrollTop = el.scrollHeight - keepScroll.current;
      keepScroll.current = null;
      return;
    }
    if (centerOn.current) {
      const row = el.querySelector<HTMLElement>(`.wv-wk[data-week="${centerOn.current.getTime()}"]`);
      if (row) {
        el.scrollTop = row.offsetTop - el.clientHeight / 2 + row.offsetHeight / 2;
        centerOn.current = null;
      }
    }
  });

  const weeks = useMemo(() => {
    const out: Date[] = [];
    for (let d = range.from; d < range.to; d = addDays(d, 7)) out.push(d);
    return out;
  }, [range]);
  const visible = useMemo(() => data.filter((s) => s.status !== "cancelled" && shown(s)), [data, shown]);

  const partLabel = useCallback((p: WorkoutPart) => p.name || t(`blk.kind.${p.kind}`), [t]);
  const labelOf = useCallback((s: SessionOccurrence) => workoutLabel(shownTraining(s, !!athleteId), partLabel) || s.title || "", [athleteId, partLabel]);

  // the words that come back most in the weeks shown: one tap marks them
  const common = useMemo(() => {
    const count = new Map<string, number>();
    for (const s of visible) for (const w of new Set(wordsOf(labelOf(s)))) count.set(w, (count.get(w) ?? 0) + 1);
    return [...count.entries()]
      .filter(([, n]) => n >= 2 && n <= visible.length / 2) // in every other session = says nothing
      .sort((a, b) => b[1] - a[1])
      .slice(0, 6)
      .map(([w]) => w);
  }, [visible, labelOf]);
  const needle = q.trim().toLowerCase();
  const hit = (s: SessionOccurrence) => !!needle && labelOf(s).toLowerCase().includes(needle);

  // each week's load and its ratio to the 4 weeks before it
  const sums = useMemo(() => {
    const all = weekSums(visible, [...prevWeeks(range.from), ...weeks], athlete);
    const byWeek = new Map(all.map((w) => [w.monday.getTime(), w]));
    const now = Date.now();
    return new Map(
      weeks.map((w) => {
        const sum = byWeek.get(w.getTime())!;
        const over = addDays(w, 7).getTime() <= now;
        const before = prevWeeks(w).map((p) => byWeek.get(p.getTime())!).filter(Boolean);
        return [w.getTime(), { ...sum, ratio: loadRatio(over ? sum.actual : sum.planned, before) }];
      })
    );
  }, [visible, weeks, range.from, athlete]);
  const maxLoad = Math.max(0.01, ...[...sums.values()].flatMap((s) => [s.planned, s.done]));
  const unit = t(getLoadMethod().unitKey);

  const today = new Date();
  const groupOf = (id: string) => groups.find((g) => g.id === id);

  const drop = (e: React.DragEvent, day: Date) => {
    e.preventDefault();
    setOverDay(null);
    const occ = dragged.current;
    dragged.current = null;
    if (!occ) return;
    const from = new Date(occ.startTime);
    const start = new Date(day);
    start.setHours(from.getHours(), from.getMinutes(), 0, 0);
    const end = new Date(start.getTime() + (new Date(occ.endTime).getTime() - from.getTime()));
    onCopy(occ, start, end);
  };

  return (
    <div className="wv-wrap">
      <div className="wv-tools">
        <label className={`wv-mark${needle ? " on" : ""}`}>
          <Search size={14} />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("wv.markPlaceholder")} />
          {q && (
            <button onClick={() => setQ("")} aria-label={t("wv.clearMark")} title={t("wv.clearMark")}>
              <X size={13} />
            </button>
          )}
        </label>
        {common.length > 0 && <span className="wv-tl">{t("wv.common")}</span>}
        {common.map((w) => (
          <button key={w} className={`wv-kw${needle === w.toLowerCase() ? " on" : ""}`} onClick={() => setQ(needle === w.toLowerCase() ? "" : w)}>
            {w}
          </button>
        ))}
        <span className="wv-grow" />
        <span className="wv-tl">{t("wv.dragHint")}</span>
      </div>

      <div className={`wv-scroll${needle ? " marking" : ""}`} ref={scrollRef}>
        <div className="wv-grid">
          <div className="wv-hd wv-hd-week">{t("wv.week")}</div>
          {Array.from({ length: 7 }, (_, i) => (
            <div key={i} className="wv-hd">
              {t(`day.full.${i}`)}
            </div>
          ))}
          <div className="wv-hd">{t("wv.load")}</div>

          <div className="wv-edge" ref={topRef} />
          {weeks.map((w) => {
            const sum = sums.get(w.getTime());
            const isBoard = w.getTime() === weekStart.getTime();
            const isNow = today >= w && today < addDays(w, 7);
            const tone = ratioTone(sum?.ratio ?? null);
            return (
              <div key={w.getTime()} className={`wv-row${isBoard ? " board" : ""}${isNow ? " now" : ""}${w > today ? " future" : ""}`}>
                <button className="wv-wk" data-week={w.getTime()} onClick={() => onGoWeek(w)} title={t("wv.goWeek")}>
                  <b>
                    {t("wv.weekN").replace("{n}", String(isoWeek(addDays(w, 3))))}
                    {isNow && <span className="wv-now">{t("board.thisWeek")}</span>}
                  </b>
                  <bdi dir="ltr">
                    {w.getDate()}.{w.getMonth() + 1} – {addDays(w, 6).getDate()}.{addDays(w, 6).getMonth() + 1}
                  </bdi>
                  {marksOf(w).map((m) => (
                    <span key={m.programId} className="wv-plan">
                      <span className="wv-phase">{m.phase}</span>
                      {m.deload ? (
                        <span className="wv-deload" title={t("plan.deload")}>
                          ↘ {t("plan.deload")}
                        </span>
                      ) : m.deloadSports?.length ? (
                        <span className="wv-deload" title={`${t("plan.deloadIn")} ${m.deloadSports.map((sp) => t(`lib.sport.${sp}`)).join(", ")}`}>
                          ↘ {m.deloadSports.map((sp) => SPORT_ICON[sp] ?? sp).join("")}
                        </span>
                      ) : null}
                    </span>
                  ))}
                </button>
                {Array.from({ length: 7 }, (_, i) => {
                  const day = addDays(w, i);
                  const key = `${day.getTime()}`;
                  const list = visible.filter((s) => sameDay(new Date(s.startTime), day)).sort((a, b) => a.startTime.localeCompare(b.startTime));
                  return (
                    <div
                      key={i}
                      className={`wv-cell${sameDay(day, today) ? " today" : ""}${overDay === key ? " over" : ""}`}
                      onDragOver={(e) => {
                        if (!dragged.current) return;
                        e.preventDefault();
                        e.dataTransfer.dropEffect = "copy";
                        if (overDay !== key) setOverDay(key);
                      }}
                      onDragLeave={() => overDay === key && setOverDay(null)}
                      onDrop={(e) => drop(e, day)}
                    >
                      {list.map((s) => {
                        const label = labelOf(s);
                        const g = groupOf(s.groupId);
                        const tip = [whenText(s, t), s.personal ? s.athleteName : s.groupName, label].filter(Boolean).join(" · ");
                        return (
                          <button
                            key={s.id}
                            draggable
                            onDragStart={(e) => {
                              dragged.current = s;
                              e.dataTransfer.effectAllowed = "copy";
                              e.dataTransfer.setData("text/plain", s.id);
                            }}
                            onDragEnd={() => {
                              dragged.current = null;
                              setOverDay(null);
                            }}
                            className={`wv-s ${feedbackTone(s, athlete)}${s.personal ? " personal" : ""}${hit(s) ? " hit" : ""}${label ? "" : " empty"}`}
                            style={{ ["--c" as string]: s.groupColor || g?.color || DEFAULT_GROUP_COLOR }}
                            onClick={() => onOpen(s)}
                            title={tip}
                          >
                            <SportMark occ={s} athleteView={!!athleteId} />
                            <span className="wv-s-t">
                              {label || t("wv.noWorkout")}
                              {!groupChosen && !athleteId && <small>{s.personal ? s.athleteName : s.groupName}</small>}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  );
                })}
                <div className="wv-sum" title={`${t("sp.planned")} ${fmtLoad(sum?.planned ?? 0)} ${unit} · ${t("sp.done")} ${fmtLoad(sum?.done ?? 0)} ${unit}`}>
                  {sum && sum.sessions > 0 ? (
                    <>
                      <div className="wv-n">
                        {fmtLoad(sum.planned)} <small>{unit}</small>
                        {sum.done > 0 && (
                          <small>
                            {" "}
                            · {t("sp.done")} {fmtLoad(sum.done)}
                          </small>
                        )}
                      </div>
                      <div className="wv-bars">
                        <i className="pl" style={{ width: `${(sum.planned / maxLoad) * 100}%` }} />
                        <i className="dn" style={{ width: `${(sum.done / maxLoad) * 100}%` }} />
                      </div>
                      {sum.ratio !== null && (
                        <span className={`wv-ratio ${tone}`} title={t("wl.ratioHint")}>
                          {t("wv.ratio")} {sum.ratio.toFixed(2)}
                        </span>
                      )}
                    </>
                  ) : (
                    <span className="wv-empty">—</span>
                  )}
                </div>
              </div>
            );
          })}
          <div className="wv-edge" ref={bottomRef} />
        </div>
        {loading && <div className="wv-loading">{t("common.loading")}</div>}
      </div>
    </div>
  );
}
