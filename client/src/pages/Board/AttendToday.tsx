import { useState } from "react";
import { X } from "lucide-react";
import type { Group } from "@/shared/types";
import { useLang } from "@/i18n/LanguageContext";
import { useAttend, type AttendCtx } from "./useAttend";

/** The athletes not expected today, folded: each with their days and "comes today". */
export function AwayList({ ids, nameOf, attend }: { ids: string[]; nameOf: (id: string) => string; attend: ReturnType<typeof useAttend> & { group: Group } }) {
  const { t } = useLang();
  const [open, setOpen] = useState(false);
  if (!ids.length) return null;
  return (
    <div className="at-away">
      <button className="at-away-h" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
        {open ? "▾" : "▸"} {t("ad.awayTitle").replace("{n}", String(ids.length))}
      </button>
      {open && (
        <div className="at-away-list">
          {ids.map((id) => {
            return (
              <div key={id} className="lv-row">
                <span className="at-name">{nameOf(id)}</span>
                {attend.tag(id)}
                <span className="at-acts">
                  <button className="bd-link" onClick={() => attend.comeToday(id)}>
                    {t("ad.comeToday")}
                  </button>
                  {attend.daysButton(id)}
                </span>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

/** For a group without levels: who comes to this session. */
export default function WhoComesDialog(props: AttendCtx & { members: string[]; nameOf: (id: string) => string; onClose: () => void }) {
  const { t } = useLang();
  const attend = useAttend(props);
  const { members, nameOf, onClose, group } = props;
  const sorted = [...members].sort((a, b) => nameOf(a).localeCompare(nameOf(b)));
  const coming = sorted.filter(attend.here);
  const away = sorted.filter((id) => !attend.here(id));
  return (
    <div className="lv-overlay" onMouseDown={onClose}>
      <div className="lv-dialog at-dialog" role="dialog" aria-modal="true" aria-label={t("ad.whoTitle")} onMouseDown={(e) => e.stopPropagation()}>
        <div className="lv-head">
          <b>{t("ad.whoTitle")}</b>
          <small>{t("ad.comingCount").replace("{n}", String(coming.length))}</small>
          <button className="bd-icon-btn" onClick={onClose} aria-label={t("board.close")}>
            <X size={16} />
          </button>
        </div>
        <div className="at-body">
          {coming.map((id) => (
            <div key={id} className="lv-row">
              <span className="at-name">{nameOf(id)}</span>
              {attend.tag(id)}
              {attend.daysButton(id)}
            </div>
          ))}
          {!coming.length && <div className="lv-empty">{t("lv.empty")}</div>}
          <AwayList ids={away} nameOf={nameOf} attend={{ ...attend, group }} />
        </div>
        <div className="lv-foot">
          <small>{t("ad.whoHint")}</small>
        </div>
      </div>
    </div>
  );
}
