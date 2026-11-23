import { useCallback, useEffect, useState } from "react";
import { Send, X } from "lucide-react";
import type { WeekPublicationStatus } from "@/shared/types";
import { getWeekStatuses, publishAllReady, publishWeek } from "@/api/publications";
import { useLang } from "@/i18n/LanguageContext";
import { toDateInput } from "./boardUtils";

const fmt = (iso: string) => {
  const d = new Date(iso);
  return `${d.getDate()}.${d.getMonth() + 1} ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
};

/**
 * Publishing state of the week (doc 18 step 6): a chip "draft / published / changes pending" for the filtered
 * group, with a confirm dialog (how many athletes get it, what is still empty), or - with no group chosen -
 * "publish everything that is ready". The athlete side that reads the published version comes later.
 */
export default function PublishControl({
  weekStart,
  groupId,
  refreshKey,
}: {
  weekStart: Date;
  groupId: string;
  /** changes whenever the board reloaded its sessions, so the state is re-read */
  refreshKey: unknown;
}) {
  const { t } = useLang();
  const week = toDateInput(weekStart);
  const [statuses, setStatuses] = useState<WeekPublicationStatus[]>([]);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const [done, setDone] = useState<number | null>(null);

  const load = useCallback(async () => {
    try {
      setStatuses(await getWeekStatuses(week, groupId || undefined));
    } catch {
      setStatuses([]); // optional: the board works without it
    }
  }, [week, groupId]);

  useEffect(() => {
    load();
  }, [load, refreshKey]);

  const one = groupId ? statuses[0] : undefined;
  const readyGroups = statuses.filter((s) => s.ready && s.state !== "published");

  const confirm = async () => {
    setBusy(true);
    setError(false);
    try {
      if (groupId) {
        await publishWeek(groupId, week);
        setDone(1);
      } else {
        setDone((await publishAllReady(week)).published.length);
      }
      await load();
      setOpen(false);
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  };

  if (groupId && !one) return null;
  if (!groupId && statuses.every((s) => s.sessions === 0)) return null;

  const stateLabel = one
    ? one.state === "published"
      ? `${t("pub.published")} · ${fmt(one.publishedAt!)}`
      : one.state === "pending"
        ? `${t("pub.pending")} · ${one.changes}`
        : t("pub.draft")
    : "";
  const missing = one ? one.sessions - one.withContent : 0;
  const recipients = groupId ? one?.recipients ?? 0 : readyGroups.reduce((n, s) => n + s.recipients, 0);

  return (
    <>
      {one && <span className={`bd-pub bd-pub-${one.state}`}>{stateLabel}</span>}
      {one ? (
        <button
          className="bd-btn"
          disabled={one.sessions === 0 || one.state === "published"}
          onClick={() => {
            setDone(null);
            setOpen(true);
          }}
        >
          <Send size={14} /> {one.state === "draft" ? t("pub.publish") : t("pub.republish")}
        </button>
      ) : (
        <button
          className="bd-btn"
          disabled={readyGroups.length === 0}
          onClick={() => {
            setDone(null);
            setOpen(true);
          }}
          title={t("pub.allHint")}
        >
          <Send size={14} /> {t("pub.all")} ({readyGroups.length})
        </button>
      )}
      {done !== null && !open && <span className="bd-pub bd-pub-published">{t("pub.done").replace("{n}", String(done))}</span>}

      {open && (
        <div className="bd-overlay" onMouseDown={() => setOpen(false)}>
          <div className="bd-dialog" onMouseDown={(e) => e.stopPropagation()} role="dialog" aria-modal="true">
            <div className="bd-dlg-head">
              <Send size={20} className="bd-dlg-icon" />
              <div className="bd-dlg-title">{groupId ? `${t("pub.confirmTitle")} · ${one?.groupName}` : t("pub.all")}</div>
              <button className="bd-icon-btn" onClick={() => setOpen(false)} aria-label={t("board.close")}>
                <X size={16} />
              </button>
            </div>
            {groupId && one ? (
              <>
                <p className="bd-pub-line">{t("pub.summary").replace("{s}", String(one.sessions)).replace("{r}", String(recipients))}</p>
                {missing > 0 && <p className="bd-pub-line bd-pub-warn">{t("pub.missing").replace("{n}", String(missing))}</p>}
                {one.state === "pending" && <p className="bd-pub-line">{t("pub.willUpdate").replace("{n}", String(one.changes))}</p>}
              </>
            ) : (
              <>
                <p className="bd-pub-line">{t("pub.allSummary").replace("{g}", String(readyGroups.length)).replace("{r}", String(recipients))}</p>
                <ul className="bd-pub-list">
                  {readyGroups.map((s) => (
                    <li key={s.groupId}>
                      {s.groupName} · {s.sessions} {t("pub.sessions")}
                    </li>
                  ))}
                </ul>
              </>
            )}
            <p className="bd-pub-line bd-pub-note">{t("pub.note")}</p>
            {error && <div className="bd-banner bd-banner-bad">{t("pub.failed")}</div>}
            <div className="bd-dlg-actions">
              <button className="bd-btn bd-btn-primary" disabled={busy} onClick={confirm}>
                {t("pub.confirm")}
              </button>
              <button className="bd-btn" onClick={() => setOpen(false)}>
                {t("board.close")}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
