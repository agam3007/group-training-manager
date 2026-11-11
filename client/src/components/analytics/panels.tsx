import { useMemo, useState } from "react";
import type { Athlete, AthleteAnalytics, GroupAnalytics, GroupWeekVolume } from "@/shared/types";
import { useLang } from "@/i18n/LanguageContext";
import "./panels.css";

const pct = (n: number) => Math.round(n * 100);

const dayMonth = (iso: string, locale: string) =>
  new Date(iso).toLocaleDateString(locale, { day: "numeric", month: "numeric" });

/** Colour class by attendance rate: healthy / watch / problem. */
export const rateTone = (rate: number | null) =>
  rate === null ? "none" : rate >= 0.8 ? "ok" : rate >= 0.6 ? "warn" : "bad";

function Segmented<T extends string | number>({
  value,
  options,
  onChange,
}: {
  value: T;
  options: { value: T; label: string }[];
  onChange: (v: T) => void;
}) {
  return (
    <div className="gd-seg" role="group">
      {options.map((o) => (
        <button key={String(o.value)} className={o.value === value ? "on" : ""} onClick={() => onChange(o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** "+12%" / "-3%" with a tone; `goodWhenUp` decides which direction is green. */
function Delta({ value, goodWhenUp = true }: { value: number | null; goodWhenUp?: boolean }) {
  if (value === null || !isFinite(value)) return null;
  const rounded = Math.round(value);
  const tone = rounded === 0 ? "none" : rounded > 0 === goodWhenUp ? "ok" : "bad";
  return (
    <span className={`gd-pill ${tone}`} dir="ltr">
      {rounded > 0 ? "+" : ""}
      {rounded}%
    </span>
  );
}

// ---------------------------------------------------------------- attendance

export function AttendancePanel({ analytics }: { analytics: GroupAnalytics | null }) {
  const { t, lang } = useLang();
  const recent = analytics?.attendance.recent ?? [];
  const rate = analytics?.attendance.rate ?? null;

  return (
    <section className="gd-card">
      <div className="gd-card-head">
        <h3>{t("gd.attendance")}</h3>
        {rate !== null && <span className={`gd-pill ${rateTone(rate)}`}>{pct(rate)}%</span>}
      </div>

      {recent.length === 0 ? (
        <div className="gd-empty">{t("gd.attendanceEmpty")}</div>
      ) : (
        <>
          <div className="gd-bars">
            {recent.map((s) => {
              const total = s.attended + s.missed;
              const r = total ? s.attended / total : 0;
              return (
                <div className="gd-bar" key={s.eventId} title={`${s.attended}/${total}`}>
                  <div className="gd-bar-value">{pct(r)}%</div>
                  <div className="gd-bar-track">
                    <div className={`gd-bar-fill ${rateTone(r)}`} style={{ height: `${Math.max(pct(r), 4)}%` }} />
                  </div>
                  <div className="gd-bar-label">{dayMonth(s.date, lang)}</div>
                </div>
              );
            })}
          </div>
          <div className="gd-caption">{t("gd.attendanceCaption").replace("{n}", String(analytics?.windowDays ?? 0))}</div>
        </>
      )}
    </section>
  );
}

export function AthleteAttendancePanel({ analytics }: { analytics: AthleteAnalytics | null }) {
  const { t, lang } = useLang();
  const recent = analytics?.attendance.recent ?? [];
  const rate = analytics?.attendance.rate ?? null;

  return (
    <section className="gd-card">
      <div className="gd-card-head">
        <h3>{t("gd.attendance")}</h3>
        {rate !== null && <span className={`gd-pill ${rateTone(rate)}`}>{pct(rate)}%</span>}
      </div>

      {recent.length === 0 ? (
        <div className="gd-empty">{t("ap.attendanceEmpty")}</div>
      ) : (
        <>
          <div className="gd-bars short">
            {recent.map((r) => (
              <div className="gd-bar" key={r.eventId} title={r.status === "ATTENDED" ? t("ap.attended") : t("ap.missed")}>
                <div className="gd-bar-track">
                  <div className={`gd-bar-fill ${r.status === "ATTENDED" ? "ok" : "bad"}`} style={{ height: "100%" }} />
                </div>
                <div className="gd-bar-label">{dayMonth(r.date, lang)}</div>
              </div>
            ))}
          </div>
          <div className="gd-caption">
            <span className="gd-legend">
              <i className="solid ok" />
              {t("ap.attended")} {analytics?.attendance.attended}
            </span>
            <span className="gd-legend">
              <i className="solid bad" />
              {t("ap.missed")} {analytics?.attendance.missed}
            </span>
            <span className="gd-caption-note">{t("gd.attendanceCaption").replace("{n}", String(analytics?.windowDays ?? 0))}</span>
          </div>
        </>
      )}
    </section>
  );
}

// ---------------------------------------------------------------------- load

type Metric = "distance" | "time" | "sessions";
type Range = 4 | 8 | 12;

const fmtMetric = (metric: Metric, v: number) => {
  if (metric === "distance") return (v / 1000).toFixed(1);
  if (metric === "time") return `${Math.floor(v / 60)}:${Math.round(v % 60).toString().padStart(2, "0")}`;
  return String(Math.round(v));
};

export function LoadPanel({ volume, scope = "group" }: { volume: GroupWeekVolume[] | undefined; scope?: "group" | "athlete" }) {
  const { t, lang } = useLang();
  const [metric, setMetric] = useState<Metric>("distance");
  const [range, setRange] = useState<Range>(8);

  const all = volume ?? [];
  const weeks = all.slice(-range);
  const value = (w: (typeof all)[number]) => (metric === "distance" ? w.meters : metric === "time" ? w.minutes : w.sessions);

  const values = weeks.map(value);
  const hasData = values.some((v) => v > 0);
  const max = Math.max(...values, 1);

  const current = values[values.length - 1] ?? 0;
  // the running week is partial, so averages and trend use completed weeks only
  const history = values.slice(0, -1);
  const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
  const avg = mean(history);
  const peak = Math.max(...values, 0);
  // trend: the later half of the completed weeks against the earlier half
  const half = Math.floor(history.length / 2);
  const older = mean(history.slice(0, half));
  const recent = mean(history.slice(history.length - half));
  const trend = history.length >= 4 && older > 0 ? ((recent - older) / older) * 100 : null;

  const unit = metric === "distance" ? t("gd.unitKm") : metric === "time" ? t("gd.unitHours") : t("gd.sessions");

  return (
    <section className="gd-card">
      <div className="gd-card-head wrap">
        <h3>{t("gd.load")}</h3>
        <div className="gd-controls">
          <Segmented
            value={metric}
            onChange={setMetric}
            options={[
              { value: "distance", label: t("gd.metricDistance") },
              { value: "time", label: t("gd.metricTime") },
              { value: "sessions", label: t("gd.metricSessions") },
            ]}
          />
          <Segmented
            value={range}
            onChange={setRange}
            options={[4, 8, 12].map((n) => ({ value: n as Range, label: `${n} ${t("gd.weeksShort")}` }))}
          />
        </div>
      </div>

      {!hasData ? (
        <div className="gd-empty">{metric === "sessions" || !all.some((w) => w.sessions) ? (scope === "athlete" ? t("ap.volumeEmpty") : t("gd.volumeEmpty")) : t("gd.metricEmpty")}</div>
      ) : (
        <>
          <div className="gd-stats">
            <div>
              <span>{t("gd.thisWeek")}</span>
              <b>
                {fmtMetric(metric, current)} <small>{unit}</small>
              </b>
            </div>
            <div>
              <span>{t("gd.weeklyAvg")}</span>
              <b>
                {fmtMetric(metric, avg)} <small>{unit}</small>
              </b>
              <Delta value={trend} />
            </div>
            <div>
              <span>{t("gd.peakWeek")}</span>
              <b>
                {fmtMetric(metric, peak)} <small>{unit}</small>
              </b>
            </div>
          </div>

          <div className="gd-plot">
            <div className="gd-plot-area">
              {avg > 0 && <div className="gd-avg-line" style={{ bottom: `${(avg / max) * 100}%` }} />}
              {weeks.map((w, i) => {
                const v = value(w);
                const h = Math.max((v / max) * 100, v ? 3 : 0);
                return (
                  <div className="gd-pcol" key={w.weekStart} title={`${w.sessions} ${t("gd.sessions")}`}>
                    <div className={`gd-pbar${i === weeks.length - 1 ? " current" : ""}`} style={{ height: `${h}%` }} />
                    <span className="gd-pval" style={{ bottom: `calc(${h}% + 3px)` }}>
                      {v ? fmtMetric(metric, v) : "—"}
                    </span>
                  </div>
                );
              })}
            </div>
            <div className="gd-plot-labels">
              {weeks.map((w) => (
                <span key={w.weekStart}>{dayMonth(w.weekStart, lang)}</span>
              ))}
            </div>
          </div>

          <div className="gd-caption">
            <span className="gd-legend">
              <i className="solid" />
              {t("gd.legendCurrent")}
            </span>
            <span className="gd-legend">
              <i className="dash" />
              {t("gd.legendAvg")}
            </span>
            <span className="gd-caption-note">{scope === "athlete" ? t("ap.volumeCaption") : t("gd.volumeCaption")}</span>
          </div>
        </>
      )}
    </section>
  );
}

// ----------------------------------------------------------------- progress

const secondsToTime = (value: number) => {
  const m = Math.floor(value / 60);
  const s = Math.round(value % 60);
  return `${m}:${s.toString().padStart(2, "0")}`;
};

const monthKey = (d: Date) => d.getFullYear() * 12 + d.getMonth();

/**
 * Group progress for one test: for each month, the average of every athlete's latest
 * result up to that month (carry-forward, so the group's make-up does not jump around).
 */
function buildProgress(athletes: Athlete[], sport: string, type: string, lowerIsBetter: boolean) {
  const perAthlete = athletes.map((a) =>
    (a.tests ?? [])
      .filter((x) => x.sport === sport && x.type === type && x.date && typeof x.value === "number")
      .map((x) => ({ at: new Date(x.date), value: x.value }))
      .sort((p, q) => p.at.getTime() - q.at.getTime()),
  );

  const dated = perAthlete.flat();
  if (dated.length === 0) return null;

  const now = new Date();
  const first = new Date(Math.min(...dated.map((d) => d.at.getTime())));
  const startKey = Math.max(monthKey(first), monthKey(now) - 11);

  const series: { key: number; avg: number; n: number }[] = [];
  for (let key = startKey; key <= monthKey(now); key++) {
    const endOfMonth = new Date(Math.floor(key / 12), (key % 12) + 1, 1).getTime();
    const latest = perAthlete
      .map((rs) => [...rs].reverse().find((r) => r.at.getTime() < endOfMonth)?.value)
      .filter((v): v is number => v !== undefined);
    if (latest.length) series.push({ key, avg: latest.reduce((a, b) => a + b, 0) / latest.length, n: latest.length });
  }

  // athletes with at least two results: did they get better?
  const measured = perAthlete.filter((rs) => rs.length >= 2);
  const improved = measured.filter((rs) => {
    const a = rs[0].value;
    const b = rs[rs.length - 1].value;
    return lowerIsBetter ? b < a : b > a;
  }).length;

  const firstAvg = series[0]?.avg;
  const lastAvg = series[series.length - 1]?.avg;
  const change = series.length >= 2 && firstAvg ? ((lowerIsBetter ? firstAvg - lastAvg : lastAvg - firstAvg) / firstAvg) * 100 : null;

  return { series, change, improved, measured: measured.length, tested: perAthlete.filter((rs) => rs.length).length, lastAvg };
}

const W = 600;
const H = 150;
const PAD = 24;

export function ProgressPanel({ athletes, scope = "group" }: { athletes: Athlete[]; scope?: "group" | "athlete" }) {
  const { t, lang } = useLang();
  const rtl = lang === "he";

  const available = useMemo(() => {
    const counts = new Map<string, { sport: string; type: string; n: number }>();
    for (const a of athletes) {
      for (const test of a.tests ?? []) {
        const key = `${test.sport}|${test.type}`;
        const cur = counts.get(key) ?? { sport: test.sport, type: test.type, n: 0 };
        cur.n++;
        counts.set(key, cur);
      }
    }
    return [...counts.entries()].sort((a, b) => b[1].n - a[1].n);
  }, [athletes]);

  const [picked, setPicked] = useState("");
  const key = picked && available.some(([k]) => k === picked) ? picked : available[0]?.[0];
  const current = available.find(([k]) => k === key)?.[1];

  const lowerIsBetter = current?.sport !== "bike";
  const progress = useMemo(
    () => (current ? buildProgress(athletes, current.sport, current.type, lowerIsBetter) : null),
    [athletes, current, lowerIsBetter],
  );

  const fmt = (v: number) => (current?.sport === "bike" ? `${Math.round(v)}w` : secondsToTime(v));

  // chart geometry
  const series = progress?.series ?? [];
  const ys = series.map((p) => p.avg);
  const lo = Math.min(...ys);
  const hi = Math.max(...ys);
  const padY = (hi - lo || hi * 0.05 || 1) * 0.25;
  const x = (i: number) => {
    const f = series.length > 1 ? i / (series.length - 1) : 0.5;
    return PAD + (rtl ? 1 - f : f) * (W - PAD * 2);
  };
  // "up" on the chart always means better
  const y = (v: number) => {
    const f = (v - (lo - padY)) / (hi + padY - (lo - padY));
    return PAD + (lowerIsBetter ? f : 1 - f) * (H - PAD * 2);
  };
  const monthLabel = (k: number) => new Date(Math.floor(k / 12), k % 12, 1).toLocaleDateString(lang, { month: "short" });

  return (
    <section className="gd-card">
      <div className="gd-card-head wrap">
        <h3>{scope === "athlete" ? t("ap.progress") : t("gd.progress")}</h3>
        {available.length > 1 && (
          <select className="gd-select" value={key} onChange={(e) => setPicked(e.target.value)}>
            {available.map(([k, v]) => (
              <option key={k} value={k}>
                {v.type}
              </option>
            ))}
          </select>
        )}
      </div>

      {!progress || !current ? (
        <div className="gd-empty">{t("gd.progressEmpty")}</div>
      ) : (
        <>
          <div className="gd-stats">
            <div>
              <span>{scope === "athlete" ? t("ap.lastResult") : t("gd.groupAvg")}</span>
              <b>{fmt(progress.lastAvg)}</b>
            </div>
            <div>
              <span>{t("gd.change")}</span>
              {progress.change === null ? <b>—</b> : <Delta value={progress.change} />}
            </div>
            <div>
              {scope === "athlete" ? (
                <>
                  <span>{t("ap.personalBest")}</span>
                  <b>{fmt(lowerIsBetter ? Math.min(...series.map((p) => p.avg)) : Math.max(...series.map((p) => p.avg)))}</b>
                </>
              ) : (
                <>
                  <span>{t("gd.improved")}</span>
                  <b>{progress.measured ? `${progress.improved}/${progress.measured}` : "—"}</b>
                </>
              )}
            </div>
          </div>

          {series.length >= 2 ? (
            <svg className="gd-line" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={t("gd.progress")}>
              {[0, 1, 2].map((i) => (
                <line key={i} className="grid" x1={PAD} x2={W - PAD} y1={PAD + (i * (H - PAD * 2)) / 2} y2={PAD + (i * (H - PAD * 2)) / 2} />
              ))}
              <polyline className="path" points={series.map((p, i) => `${x(i)},${y(p.avg)}`).join(" ")} />
              {series.map((p, i) => (
                <g key={p.key}>
                  <circle className={i === series.length - 1 ? "pt last" : "pt"} cx={x(i)} cy={y(p.avg)} r={i === series.length - 1 ? 5 : 3.5}>
                    <title>{`${fmt(p.avg)} · ${p.n}`}</title>
                  </circle>
                  {(i === 0 || i === series.length - 1) && (
                    <text className="val" x={x(i)} y={y(p.avg) - 10} textAnchor="middle">
                      {fmt(p.avg)}
                    </text>
                  )}
                  <text className="lbl" x={x(i)} y={H - 4} textAnchor="middle">
                    {monthLabel(p.key)}
                  </text>
                </g>
              ))}
            </svg>
          ) : (
            <div className="gd-empty">{t("gd.progressNeedMore")}</div>
          )}

          <div className="gd-caption">
            <span className="gd-caption-note">
              {scope === "athlete"
                ? t("ap.progressCaption")
                : t("gd.progressCaption").replace("{n}", String(progress.tested)).replace("{total}", String(athletes.length))}
            </span>
          </div>
        </>
      )}
    </section>
  );
}
