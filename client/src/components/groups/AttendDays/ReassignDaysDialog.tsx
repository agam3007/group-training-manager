import { useState } from "react";
import { X } from "lucide-react";
import type { Group } from "@/shared/types";
import { updateGroup } from "@/api/group";
import { useLang } from "@/i18n/LanguageContext";
import { dayShort, daysText, groupDays, strandedOf, suggestDays, withDays } from "./attendDays";
import "./AttendDays.css";

interface Props {
  group: Group;
  /** the group's days before the change (for the suggestion); empty = no suggestion */
  oldDays: number[];
  nameOf: (athleteId: string) => string;
  members: string[];
  onSaved: (g: Group) => void;
  onClose: () => void;
}

/**
 * The group's days changed and some athletes were kept on a day that is gone: pick their new days. Each row starts on a
 * suggestion (a removed day goes to the added day in its place), to keep or change.
 */
export default function ReassignDaysDialog({ group, oldDays, nameOf, members, onSaved, onClose }: Props) {
  const { t } = useLang();
  const days = groupDays(group);
  const stranded = strandedOf(group, members);
  const ids = Object.keys(stranded).sort((a, b) => nameOf(a).localeCompare(nameOf(b)));
  // undefined = every session
  const [pick, setPick] = useState<Record<string, number[] | undefined>>(() =>
    Object.fromEntries(ids.map((id) => {
      const s = suggestDays(stranded[id], oldDays, days);
      return [id, s.length ? s : undefined];
    }))
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);

  const toggle = (id: string, d: number) =>
    setPick((p) => {
      const cur = p[id] ?? days;
      const next = cur.includes(d) ? cur.filter((x) => x !== d) : [...cur, d].sort((a, b) => a - b);
      return { ...p, [id]: next.length ? next : undefined };
    });

  const save = async () => {
    setBusy(true);
    setError(false);
    try {
      let next = group;
      for (const id of ids) next = { ...next, attendDays: withDays(next, id, pick[id]) };
      const saved = await updateGroup(group.id, { attendDays: next.attendDays ?? {} });
      if (!saved?.id) throw new Error("save failed");
      onSaved(saved);
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="ad-overlay" onMouseDown={onClose}>
      <div className="ad-dialog" role="dialog" aria-modal="true" aria-label={t("ad.reassign.title")} onMouseDown={(e) => e.stopPropagation()}>
        <div className="ad-dialog-h">
          <b>{t("ad.reassign.title")}</b>
          <button className="ad-x" onClick={onClose} aria-label={t("board.close")}>
            <X size={16} />
          </button>
        </div>
        <p className="ad-dialog-p">
          {t("ad.reassign.text").replace("{d}", days.length ? daysText(days, t) : "—")}
        </p>
        <div className="ad-rows">
          {ids.map((id) => (
            <div className="ad-row" key={id}>
              <span className="ad-name">{nameOf(id)}</span>
              <small className="ad-was">{t("ad.reassign.was").replace("{d}", daysText(stranded[id], t))}</small>
              <span className="ad-days">
                {days.map((d) => (
                  <button key={d} type="button" className={(pick[id] ?? days).includes(d) ? "on" : ""} onClick={() => toggle(id, d)}>
                    {dayShort(d, t)}
                  </button>
                ))}
              </span>
              <label className="ad-every">
                <input type="checkbox" checked={!pick[id]} onChange={(e) => setPick((p) => ({ ...p, [id]: e.target.checked ? undefined : days.slice(0, 1) }))} />
                {t("ad.every")}
              </label>
            </div>
          ))}
        </div>
        {error && <div className="ad-error">{t("ad.saveFailed")}</div>}
        <div className="ad-dialog-f">
          <button className="ad-btn2" onClick={onClose} disabled={busy}>
            {t("ad.reassign.later")}
          </button>
          <button className="ad-btn2 primary" onClick={save} disabled={busy || !ids.length}>
            {t("ad.reassign.save")}
          </button>
        </div>
      </div>
    </div>
  );
}
