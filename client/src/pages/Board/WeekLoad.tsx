import { useMemo, useState } from "react";
import { BarChart3, ChevronDown, Zap } from "lucide-react";
import type { SessionOccurrence, TrainingSnapshot } from "@/shared/types";
import { useLang } from "@/i18n/LanguageContext";
import { getLoadMethod } from "@/load/loadEngine";
import { stepStats } from "./workoutParts";
import { SPORT_ICON, asSport, sameDay } from "./boardUtils";
const ZONES = ["Z1", "Z2", "Z3", "Z4", "Z5"];

interface SportSum {
  count: number;
  meters: number;
  minutes: number;
}
interface WeekSum {
  load: number;
  sessions: number;
  noPlan: number;
  meters: number;
  perDay: number[];
  bySport: Record<string, SportSum>;
  /** meters (or minutes where a step has no distance) per intensity zone */
  zones: Record<string, number>;
}

/**
 * What a session holds for the one who does it: in an athlete's view their own workout ("replaced") or the group's at
 * their % ("adapted"); otherwise the session's workout.
 */
function effective(s: SessionOccurrence, athleteView: boolean): { training?: TrainingSnapshot; scale: number } {
  if (athleteView && s.myPlan?.mode === "replaced") return { training: s.myPlan.training ?? s.plannedTraining, scale: 1 };
  if (athleteView && s.myPlan?.mode === "adapted") return { training: s.plannedTraining, scale: (s.myPlan.scale ?? 100) / 100 };
  return { training: s.plannedTraining, scale: 1 };
}

/**
 * The sports a session counts for: its workout's (own type + every multi-sport set) once written, else the sports set
 * on the session (its schedule slot or the one-time session), else the group's sport.
 */
function sportsOf(s: SessionOccurrence, training?: TrainingSnapshot): string[] {
  if (training) {
    const set = new Set<string>([training.type, ...(training.steps ?? []).map((x) => x.sport)].filter((x): x is NonNullable<typeof x> => !!x));
    if (set.size) return [...set];
  }
  if (s.sports?.length) return s.sports;
  return [asSport(s.sport) ?? s.sport ?? ""];
}

function summarize(sessions: SessionOccurrence[], days: Date[], athleteView: boolean): WeekSum {
  const method = getLoadMethod();
  const sum: WeekSum = { load: 0, sessions: 0, noPlan: 0, meters: 0, perDay: days.map(() => 0), bySport: {}, zones: {} };
  for (const s of sessions) {
    if (s.status === "cancelled") continue;
    const { training, scale } = effective(s, athleteView);
    const load = method.of({ ...s, plannedTraining: training }) * scale;
    const list = sportsOf(s, training);
    const sport = list[0];
    sum.load += load;
    sum.sessions += 1;
    if (!training) sum.noPlan += 1;
    const di = days.findIndex((d) => sameDay(d, new Date(s.startTime)));
    if (di >= 0) sum.perDay[di] += load;
    // a combined session counts once in each of its sports; its time is shared between them
    for (const sp of list) {
      const row = (sum.bySport[sp] ??= { count: 0, meters: 0, minutes: 0 });
      row.count += 1;
      row.minutes += (load * 60) / list.length;
    }
    // distance by the sport of each set (a multi-sport workout splits its meters)
    for (const step of training?.steps ?? []) {
      const st = stepStats([step]);
      const m = st.meters * scale;
      if (m > 0) {
        const sp = step.sport ?? sport;
        (sum.bySport[sp] ??= { count: 0, meters: 0, minutes: 0 }).meters += m;
        sum.meters += m;
      }
      const z = step.intensity?.toUpperCase();
      if (z && ZONES.includes(z)) sum.zones[z] = (sum.zones[z] ?? 0) + (m || st.minutes * scale);
    }
  }
  return sum;
}

const one = (n: number) => (Math.round(n * 10) / 10).toString();
const km = (m: number) => (m >= 10000 ? Math.round(m / 1000).toString() : (Math.round(m / 100) / 10).toString());

/**
 * The week's load meter (from the WEEKLY PLAN wireframe's week summary): the planned load against the season plan's
 * target, the change from last week, sessions and distance by sport; a click opens the load per day, intensity zones
 * and the comparison with last week. The load number comes from the load engine (today: hours).
 */
export default function WeekLoad({
  sessions,
  prevSessions,
  days,
  target,
  athleteView,
}: {
  sessions: SessionOccurrence[];
  /** last week's sessions, same filters; null = not loaded */
  prevSessions: SessionOccurrence[] | null;
  days: Date[];
  /** the season plan's target for this week, in the load unit */
  target?: number;
  /** the board is filtered to one athlete: count their own version of each session */
  athleteView: boolean;
}) {
  const { t } = useLang();
  const [open, setOpen] = useState(false);
  const unit = t(getLoadMethod().unitKey);
  const cur = useMemo(() => summarize(sessions, days, athleteView), [sessions, days, athleteView]);
  const prevDays = useMemo(() => days.map((d) => new Date(d.getTime() - 7 * 24 * 3600 * 1000)), [days]);
  const prev = useMemo(() => (prevSessions ? summarize(prevSessions, prevDays, athleteView) : null), [prevSessions, prevDays, athleteView]);

  if (cur.sessions === 0 && !target) return null;

  const pct = target ? Math.round((cur.load / target) * 100) : 0;
  const delta = prev && prev.load > 0 ? Math.round(((cur.load - prev.load) / prev.load) * 100) : null;
  const sports = Object.entries(cur.bySport)
    .filter(([, v]) => v.count > 0 || v.meters > 0)
    .sort((a, b) => b[1].count - a[1].count);
  const sportName = (k: string) => (asSport(k) ? t(`lib.sport.${k}`) : k || t("wl.other"));
  const zoneTotal = Object.values(cur.zones).reduce((a, b) => a + b, 0);
  const maxDay = Math.max(...cur.perDay, 0.01);

  const deltaCls = (d: number) => (d > 10 ? "up" : d < -10 ? "down" : "");
  const change = (a: number, b: number) => (b > 0 ? Math.round(((a - b) / b) * 100) : null);

  return (
    <section className={`wl${open ? " open" : ""}`}>
      <button className="wl-head" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
        <span className="wl-title">
          <BarChart3 size={15} /> {t("wl.title")} <ChevronDown size={14} className="wl-chev" />
        </span>
        <span className="wl-chip wl-load" title={t("wl.loadHint")}>
          <Zap size={14} /> {t("wl.load")} <b>{one(cur.load)}</b> {unit}
          {target ? (
            <>
              {" "}
              / {t("wl.target")} {one(target)} {unit}
              <i className={`wl-bar${pct > 110 ? " over" : ""}`}>
                <i style={{ width: `${Math.min(100, pct)}%` }} />
              </i>
              <small>{pct}%</small>
            </>
          ) : null}
        </span>
        {zoneTotal > 0 && (
          <span className="wl-zonebar" aria-hidden>
            {ZONES.filter((z) => cur.zones[z]).map((z) => (
              <i key={z} className={`wl-${z.toLowerCase()}`} style={{ flex: cur.zones[z] }} />
            ))}
          </span>
        )}
        {sports.map(([k, v]) => (
          <span key={k} className="wl-chip">
            {SPORT_ICON[k] ?? "•"} {sportName(k)} <b>{v.count}</b>
            {v.meters > 0 ? ` · ${km(v.meters)} ${t("tp.km")}` : v.minutes > 0 ? ` · ${Math.round(v.minutes)} ${t("plan.min")}` : ""}
          </span>
        ))}
        {delta !== null && (
          <span className="wl-chip">
            {t("wl.vsPrev")} <b className={deltaCls(delta)}>{`${delta > 0 ? "+" : ""}${delta}%`}</b>
          </span>
        )}
        <span className="wl-stat">
          <b>{cur.sessions}</b> {t("wl.sessions")}
        </span>
        {cur.noPlan > 0 && <span className="wl-chip wl-warn">{t("wl.noPlan").replace("{n}", String(cur.noPlan))}</span>}
      </button>

      {open && (
        <div className="wl-extra">
          <div className="wl-tile">
            <h4>
              <Zap size={13} /> {t("wl.byDay")}
            </h4>
            <div className="wl-days">
              {cur.perDay.map((v, i) => (
                <div key={i} className="wl-day" title={`${one(v)} ${unit}`}>
                  <small>{v > 0 ? one(v) : ""}</small>
                  <i style={{ height: Math.max(2, Math.round((v / maxDay) * 44)), opacity: v ? 1 : 0.25 }} />
                  <span>{t(`day.short.${days[i].getDay()}`)}</span>
                </div>
              ))}
            </div>
          </div>

          <div className="wl-tile">
            <h4>
              <BarChart3 size={13} /> {t("wl.vsPrev")}
            </h4>
            {prev && prev.sessions > 0 ? (
              <table className="wl-cmp">
                <thead>
                  <tr>
                    <th />
                    <th>{t("wl.prevWeek")}</th>
                    <th>{t("wl.thisWeek")}</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {[
                    { k: "wl.load", a: cur.load, b: prev.load, f: (n: number) => `${one(n)} ${unit}` },
                    { k: "wl.sessions", a: cur.sessions, b: prev.sessions, f: (n: number) => String(n) },
                    ...(cur.meters || prev.meters ? [{ k: "wl.distance", a: cur.meters, b: prev.meters, f: (n: number) => `${km(n)} ${t("tp.km")}` }] : []),
                  ].map((r) => {
                    const c = change(r.a, r.b);
                    return (
                      <tr key={r.k}>
                        <th>{t(r.k)}</th>
                        <td>{r.f(r.b)}</td>
                        <td>
                          <b>{r.f(r.a)}</b>
                        </td>
                        <td className={c !== null ? deltaCls(c) : ""}>{c !== null ? `${c > 0 ? "+" : ""}${c}%` : ""}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            ) : (
              <div className="wl-note">{prev ? t("wl.prevNone") : t("common.loading")}</div>
            )}
          </div>

          <div className="wl-tile">
            <h4>
              <Zap size={13} /> {t("wl.zones")}
            </h4>
            {zoneTotal > 0 ? (
              ZONES.filter((z) => cur.zones[z]).map((z) => {
                const p = Math.round((cur.zones[z] / zoneTotal) * 100);
                return (
                  <div key={z} className="wl-zone">
                    <span>{z}</span>
                    <i className="wl-zone-bar">
                      <i className={`wl-${z.toLowerCase()}`} style={{ width: `${p}%` }} />
                    </i>
                    <small>{p}%</small>
                  </div>
                );
              })
            ) : (
              <div className="wl-note">{t("wl.noZones")}</div>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
