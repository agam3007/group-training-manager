/**
 * The athlete's watch on the board (wireframe design/wireframes/board-watch-sync.html), through Intervals.icu:
 *  - WatchMark: ⌚✓ on a session that is on the watch
 *  - DeviceLine / DeviceBox: what the watch recorded for a session (on the block / in the feedback form)
 *  - UnplannedItem: done on the watch, not planned (a grey block: add it as a done session, or hide it)
 *  - WatchSection: the side panel's card (link, zones per sport, auto-send, pull, send the week)
 *  - WatchRow: the session window's line for a coming session (on the watch / send / remove)
 */
import { useState } from "react";
import { X } from "lucide-react";
import type { DeviceActivity, SessionOccurrence, TrainingType, WatchLink, WatchStatus, ZoneTarget } from "@/shared/types";
import { useLang } from "@/i18n/LanguageContext";
import { deviceOf } from "./boardUtils";
import { linkWatch, removeFromWatch, sendToWatch, unlinkWatch, updateWatch, WatchError } from "@/api/watch";
import "./Watch.css";

const INTERVALS = "https://intervals.icu";

// ---------- helpers ----------

const minutesOf = (sec?: number) => (sec ? Math.round(sec / 60) : undefined);
function clock(sec?: number): string | undefined {
  if (!sec) return undefined;
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = Math.round(sec % 60);
  return h ? `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}` : `${m}:${String(s).padStart(2, "0")}`;
}
const km = (m?: number) => (m ? (m / 1000).toFixed(m < 10000 ? 1 : 0) : undefined);

function useAgo() {
  const { t } = useLang();
  return (iso?: string) => {
    if (!iso) return "";
    const min = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
    if (min < 1) return t("watch.justNow");
    if (min < 60) return t("watch.minAgo").replace("{n}", String(min));
    const h = Math.round(min / 60);
    if (h < 24) return t("watch.hAgo").replace("{n}", String(h));
    return new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "numeric" });
  };
}

function errText(t: (k: string) => string, e: unknown) {
  const code = e instanceof WatchError ? e.code : "";
  const key = `watch.err.${code}`;
  const txt = t(key);
  return txt === key ? t("watch.err.generic") : txt;
}

// ---------- on the board ----------

export function WatchMark({ occ }: { occ: SessionOccurrence }) {
  const { t } = useLang();
  if (!occ.watch) return null;
  return (
    <span className="wt-mark" title={t("watch.onWatch")} aria-label={t("watch.onWatch")}>
      ⌚✓
    </span>
  );
}

export function DeviceLine({ occ, athleteId }: { occ: SessionOccurrence; athleteId?: string }) {
  const { t } = useLang();
  const d = deviceOf(occ, athleteId);
  if (!d) return null;
  const min = minutesOf(d.movingTime ?? d.elapsedTime);
  return (
    <span className="wt-line" title={`${t("watch.fromWatch")} · ${d.name ?? d.type ?? ""}`}>
      <span>⌚ {min ? `${min} ${t("plan.min")}` : ""}</span>
      {km(d.distance) && <span>{`${km(d.distance)} ${t("tp.km")}`}</span>}
      {d.avgHr && <span>❤ {Math.round(d.avgHr)}</span>}
    </span>
  );
}

export function UnplannedItem({ act, onAdopt, onIgnore }: { act: DeviceActivity; onAdopt: (a: DeviceActivity) => void; onIgnore: (a: DeviceActivity) => void }) {
  const { t } = useLang();
  const min = minutesOf(act.movingTime ?? act.elapsedTime);
  const sport = act.sport ? t(`lib.sport.${act.sport}`) : act.type;
  return (
    <div className="wt-ghost" title={t("watch.unplanned")}>
      <button className="wt-ghost-x" title={t("watch.ignore")} aria-label={t("watch.ignore")} onClick={() => onIgnore(act)}>
        <X size={12} />
      </button>
      <button className="wt-ghost-main" onClick={() => onAdopt(act)}>
        <span className="wt-ghost-name">⌚ {[sport, act.name].filter(Boolean).join(" · ")}</span>
        <span className="wt-ghost-tot">
          {[act.startLocal.slice(11, 16), min && `${min} ${t("plan.min")}`, km(act.distance) && `${km(act.distance)} ${t("tp.km")}`, act.avgHr && `❤ ${Math.round(act.avgHr)}`]
            .filter(Boolean)
            .join(" · ")}
        </span>
        <span className="wt-ghost-act">{t("watch.adopt")}</span>
      </button>
    </div>
  );
}

/** the watch's numbers in the feedback form, against the plan's minutes */
export function DeviceBox({ device, plannedMinutes }: { device: DeviceActivity; plannedMinutes?: number }) {
  const { t } = useLang();
  const moving = device.movingTime ?? device.elapsedTime;
  const pct = plannedMinutes && moving ? Math.round((moving / 60 / plannedMinutes) * 100) : undefined;
  return (
    <div className="wt-box">
      <div className="wt-box-h">
        <span>
          ⌚ {t("watch.fromWatch")} · {device.type ?? ""} · <bdi dir="ltr">{device.startLocal.slice(11, 16)}</bdi>
        </span>
        <a href={`${INTERVALS}/activities/${device.externalId}`} target="_blank" rel="noreferrer">
          {t("watch.openIntervals")} ↗
        </a>
      </div>
      <div className="wt-stats">
        <div>
          <b dir="ltr">{clock(moving) ?? "—"}</b>
          <span>{t("watch.time")}</span>
        </div>
        <div>
          <b dir="ltr">{km(device.distance) ? `${km(device.distance)} km` : "—"}</b>
          <span>{t("watch.distance")}</span>
        </div>
        <div>
          <b dir="ltr">{device.avgHr ? Math.round(device.avgHr) : "—"}</b>
          <span>{t("watch.avgHr")}</span>
        </div>
        <div>
          <b dir="ltr">{device.load ?? "—"}</b>
          <span>{t("watch.load")}</span>
        </div>
      </div>
      {pct !== undefined && <div className="wt-vs">{t("watch.vsPlan").replace("{min}", String(plannedMinutes)).replace("{pct}", String(pct))}</div>}
    </div>
  );
}

// ---------- the session window ----------

export function WatchRow({ occ, athleteId, link, onChanged }: { occ: SessionOccurrence; athleteId: string; link: WatchLink; onChanged: () => void }) {
  const { t } = useLang();
  const ago = useAgo();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setError("");
    try {
      await fn();
      onChanged();
    } catch (e) {
      setError(errText(t, e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="wt-row">
      <span className="wt-row-i">⌚</span>
      <div className="wt-row-t">
        <div>{occ.watch ? t("watch.onWatch") : link.autoSend ? t("watch.notYet") : t("watch.notSent")}</div>
        <small>{occ.watch ? `${t("watch.updated")} ${ago(occ.watch.sentAt)} · ${t("watch.toGarmin")}` : link.autoSend ? t("watch.autoHint") : ""}</small>
        {error && <small className="wt-err">{error}</small>}
      </div>
      {occ.watch ? (
        <button className="bd-btn" disabled={busy} onClick={() => run(() => removeFromWatch(occ.id, athleteId))}>
          {t("watch.remove")}
        </button>
      ) : (
        <button className="bd-btn" disabled={busy} onClick={() => run(() => sendToWatch(occ.id, athleteId))}>
          {t("watch.send")}
        </button>
      )}
    </div>
  );
}

// ---------- the side panel ----------

type Zoning = Partial<Record<TrainingType, ZoneTarget>>;
/** what a zone means on the watch per sport: the target it guides by, and optionally a second measure shown as text */
interface ZoneOption {
  target: ZoneTarget;
  cue?: ZoneTarget;
}
const TARGET_SPORTS: { sport: TrainingType; options: ZoneOption[] }[] = [
  { sport: "run", options: [{ target: "HR" }, { target: "PACE" }, { target: "HR", cue: "PACE" }] },
  { sport: "bike", options: [{ target: "HR" }, { target: "POWER" }, { target: "POWER", cue: "HR" }] },
];
const DEFAULT_TARGET: Zoning = { run: "HR", bike: "HR" };
const sameOption = (o: ZoneOption, target?: ZoneTarget, cue?: ZoneTarget) => o.target === target && (o.cue ?? undefined) === (cue ?? undefined);

export function WatchSection({
  athleteId,
  status,
  syncing,
  lastSync,
  weekSessions,
  onStatus,
  onSync,
  onChanged,
}: {
  athleteId: string;
  status: WatchStatus | null;
  syncing: boolean;
  /** what the last pull brought (new activities) */
  lastSync?: { pulled: number; errors?: string[] };
  /** the shown week's coming sessions of the athlete, for "send the week" */
  weekSessions: SessionOccurrence[];
  onStatus: (s: WatchStatus) => void;
  onSync: () => void;
  onChanged: () => void;
}) {
  const { t } = useLang();
  const ago = useAgo();
  const link = status?.link;
  const [editing, setEditing] = useState(false);
  const [externalId, setExternalId] = useState(link?.externalId ?? "");
  const [targets, setTargets] = useState<Zoning>(link?.targets ?? DEFAULT_TARGET);
  const [cues, setCues] = useState<Zoning>(link?.cues ?? {});
  const optionText = (o: ZoneOption) => (o.cue ? `${t(`watch.by.${o.target}`)} + ${t(`watch.by.${o.cue}`)}` : t(`watch.by.${o.target}`));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [sentWeek, setSentWeek] = useState<number | null>(null);

  if (!status) return null;

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError("");
    try {
      await fn();
    } catch (e) {
      setError(errText(t, e));
    } finally {
      setBusy(false);
    }
  };

  const connect = () =>
    run(async () => {
      const l = await linkWatch(athleteId, { externalId: externalId.trim(), targets, cues, autoSend: link?.autoSend ?? true });
      onStatus({ ...status, link: l });
      setEditing(false);
      onSync();
    });

  const setAuto = (autoSend: boolean) =>
    run(async () => {
      const l = await updateWatch(athleteId, { autoSend });
      onStatus({ ...status, link: l });
      if (autoSend) onSync();
    });

  const disconnect = () =>
    run(async () => {
      if (!window.confirm(t("watch.disconnectAsk"))) return;
      await unlinkWatch(athleteId);
      onStatus({ ...status, link: undefined });
      setEditing(false);
      onChanged();
    });

  const sendWeek = () =>
    run(async () => {
      let n = 0;
      for (const s of weekSessions) {
        try {
          await sendToWatch(s.id, athleteId);
          n++;
        } catch (e) {
          if (!(e instanceof WatchError && e.code === "EMPTY")) throw e; // nothing written: skipped
        }
      }
      setSentWeek(n);
      onChanged();
    });

  const byName = (sp: TrainingType) =>
    optionText({ target: (link?.targets ?? DEFAULT_TARGET)[sp] ?? DEFAULT_TARGET[sp] ?? "HR", cue: link?.cues?.[sp] });

  if (!status.configured && !link) {
    return (
      <section className="sp-sec wt-sec">
        <h4>⌚ {t("watch.title")}</h4>
        <div className="sp-muted">{t("watch.notConfigured")}</div>
      </section>
    );
  }

  if (!link || editing) {
    return (
      <section className="sp-sec wt-sec">
        <h4>
          ⌚ {t("watch.title")}
          {editing && (
            <button className="sp-more" onClick={() => setEditing(false)}>
              {t("common.cancel")}
            </button>
          )}
        </h4>
        {!link && <div className="wt-state off">○ {t("watch.notConnected")}</div>}
        <label className="wt-label" htmlFor="wt-id">
          {t("watch.idLabel")}
        </label>
        <input id="wt-id" className="wt-input" dir="ltr" placeholder="i123456" value={externalId} onChange={(e) => setExternalId(e.target.value)} disabled={!!link} />
        <div className="wt-hint">{t("watch.idHint")}</div>
        {TARGET_SPORTS.map(({ sport, options }) => (
          <div key={sport} className="wt-zrow">
            <span>{t(`watch.zonesBy.${sport}`)}</span>
            <span className="wt-seg">
              {options.map((o) => (
                <button
                  key={optionText(o)}
                  type="button"
                  className={sameOption(o, targets[sport] ?? DEFAULT_TARGET[sport], cues[sport]) ? "on" : ""}
                  onClick={() => {
                    setTargets((x) => ({ ...x, [sport]: o.target }));
                    setCues((x) => ({ ...x, [sport]: o.cue }));
                  }}
                >
                  {optionText(o)}
                </button>
              ))}
            </span>
          </div>
        ))}
        {Object.values(cues).some(Boolean) && <div className="wt-hint">{t("watch.cueHint")}</div>}
        {error && <div className="wt-err">{error}</div>}
        <div className="wt-btns">
          {link ? (
            <>
              <button
                className="sp-btn primary"
                disabled={busy}
                onClick={() =>
                  run(async () => {
                    const l = await updateWatch(athleteId, { targets, cues });
                    onStatus({ ...status, link: l });
                    setEditing(false);
                    onSync();
                  })
                }
              >
                {t("common.save")}
              </button>
              <button className="sp-btn wt-danger" disabled={busy} onClick={disconnect}>
                {t("watch.disconnect")}
              </button>
            </>
          ) : (
            <button className="sp-btn primary" disabled={busy || !externalId.trim()} onClick={connect}>
              {busy ? "…" : t("watch.connect")}
            </button>
          )}
        </div>
      </section>
    );
  }

  return (
    <section className="sp-sec wt-sec">
      <h4>
        ⌚ {t("watch.title")}
        <button
          className="sp-more"
          onClick={() => {
            setExternalId(link.externalId);
            setTargets(link.targets ?? DEFAULT_TARGET);
            setCues(link.cues ?? {});
            setEditing(true);
          }}
        >
          {t("watch.settings")}
        </button>
      </h4>
      <div className="wt-state">
        <span className="wt-ok">●</span> {t("watch.connected")}
      </div>
      <div className="wt-meta">
        <bdi dir="ltr">{link.externalId}</bdi>
        <br />
        {`${t("watch.zonesBy.run")} ${byName("run")} · ${t("watch.zonesBy.bike")} ${byName("bike")}`}
        <br />
        {syncing ? t("watch.syncing") : link.pulledAt ? `${t("watch.pulled")} ${ago(link.pulledAt)}${lastSync?.pulled ? ` · ${t("watch.newActs").replace("{n}", String(lastSync.pulled))}` : ""}` : ""}
        {sentWeek !== null && (
          <>
            <br />
            {t("watch.sentWeek").replace("{n}", String(sentWeek))}
          </>
        )}
      </div>
      {!!lastSync?.errors?.length && <div className="wt-err">{t("watch.syncErrors")}</div>}
      <label className="wt-tgl">
        <input type="checkbox" checked={link.autoSend} disabled={busy} onChange={(e) => setAuto(e.target.checked)} />
        <span className="wt-sw" aria-hidden />
        {t("watch.autoSend")}
      </label>
      {error && <div className="wt-err">{error}</div>}
      <div className="wt-btns">
        <button className="sp-btn" disabled={busy || syncing} onClick={onSync}>
          ↻ {t("watch.pull")}
        </button>
        <button className="sp-btn" disabled={busy || syncing || !weekSessions.length} onClick={sendWeek}>
          ⌚ {t("watch.sendWeek")}
        </button>
      </div>
    </section>
  );
}
