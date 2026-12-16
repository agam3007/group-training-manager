import { useState } from "react";
import { createPortal } from "react-dom";
import { RotateCcw, Trash2 } from "lucide-react";
import type { SessionOccurrence } from "@/shared/types";
import { cancelSession, moveSession, removeSessionException } from "@/api/sessions";
import { useLang } from "@/i18n/LanguageContext";
import DuplicateSession from "./DuplicateSession";
import { useFloatingPop } from "./useFloatingPop";

/** a change made from a block: the board shows `text` (with undo when there is one) and reloads */
export type BlockChange = (text: string, undo?: () => Promise<unknown>) => void;

/**
 * Delete from the block: a one-time session is deleted, a session of the recurring schedule is cancelled on this date
 * only (with undo), a cancelled one is restored. A short confirm first, except for restore.
 */
function DeleteSession({ occ, onChange }: { occ: SessionOccurrence; onChange: BlockChange }) {
  const { t } = useLang();
  const { open, setOpen, ref, toggle, popProps } = useFloatingPop(260, 150);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const extra = occ.status === "extra";

  const stop = (e: React.SyntheticEvent) => {
    e.stopPropagation();
    e.preventDefault();
  };

  if (occ.status === "cancelled") {
    return (
      <span className="bd-dup" ref={ref}>
        <span
          role="button"
          tabIndex={0}
          className="bd-dup-btn"
          title={t("board.restore")}
          aria-label={t("board.restore")}
          onMouseDown={(e) => e.stopPropagation()}
          onClick={async (e) => {
            stop(e);
            try {
              await removeSessionException(occ.id);
              onChange(t("blk.restored"));
            } catch {
              onChange(t("board.error"));
            }
          }}
        >
          <RotateCcw size={13} />
        </span>
      </span>
    );
  }

  const run = async () => {
    setBusy(true);
    setError(false);
    try {
      if (extra) {
        await removeSessionException(occ.id);
        onChange(t("blk.deleted"));
      } else {
        await cancelSession(occ.id);
        // undo: back to the slot, or back to where a moved session was
        const undo = () =>
          occ.status === "moved" ? moveSession(occ.id, new Date(occ.startTime), new Date(occ.endTime)) : removeSessionException(occ.id);
        onChange(t("blk.cancelled"), undo);
      }
      setOpen(false);
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <span className="bd-dup" ref={ref}>
      <span
        role="button"
        tabIndex={0}
        className={`bd-dup-btn bd-del-btn${open ? " on" : ""}`}
        title={extra ? t("board.deleteExtra") : t("sd.cancelSession")}
        aria-label={extra ? t("board.deleteExtra") : t("sd.cancelSession")}
        aria-expanded={open}
        onMouseDown={(e) => e.stopPropagation()}
        onClick={(e) => {
          setError(false);
          toggle(e);
        }}
        onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && toggle(e)}
      >
        <Trash2 size={13} />
      </span>
      {open &&
        createPortal(
          <div className="sd-pop dup-pop del-pop" role="dialog" {...popProps}>
            <b>{extra ? t("sd.deleteAsk") : t("sd.cancelAsk")}</b>
            <p>{extra ? t("sd.deleteDesc") : t("blk.cancelDesc")}</p>
            {error && <div className="bd-error">{t("board.error")}</div>}
            <div className="sd-pop-actions">
              <button className="bd-btn bd-btn-danger" disabled={busy} onClick={run}>
                {extra ? t("sd.doDelete") : t("sd.doCancel")}
              </button>
              <button className="bd-link" onClick={() => setOpen(false)}>
                {t("sd.back")}
              </button>
            </div>
          </div>,
          document.body
        )}
    </span>
  );
}

/** The buttons that show on a session block on hover: duplicate and delete / cancel (or restore). */
export default function BlockActions({ occ, onDuplicated, onChange }: { occ: SessionOccurrence; onDuplicated: (n: number) => void; onChange: BlockChange }) {
  if (occ.source) return null; // a workout from the old calendar: read-only here
  return (
    <span className="bd-acts">
      {occ.status !== "cancelled" && <DuplicateSession compact occ={occ} onDone={onDuplicated} />}
      <DeleteSession occ={occ} onChange={onChange} />
    </span>
  );
}
