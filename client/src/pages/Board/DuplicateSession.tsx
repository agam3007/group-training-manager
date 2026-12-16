import { useState } from "react";
import { createPortal } from "react-dom";
import { CopyPlus } from "lucide-react";
import type { SessionOccurrence, TimeOfDay } from "@/shared/types";
import { duplicateSession } from "@/api/sessions";
import { useLang } from "@/i18n/LanguageContext";
import TimeOfDayPicker from "./TimeOfDayPicker";
import { useFloatingPop } from "./useFloatingPop";
import { addDays, fromInputs, sameDay, startOfWeek, toDateInput, toTimeInput, todRange } from "./boardUtils";

const POP_W = 330;
const POP_H = 360;

/**
 * "Duplicate": copies of this session (workout, levels, lanes, place, sports) on days of this
 * week and the next, at the same time or another one (a part of the day for a personal session). Each copy is a
 * one-time session of the same group / athlete. `compact` = the small ⧉ on a session block of the board (shown on
 * hover); otherwise the button in the session window's header. The panel floats over the page (fixed, in a portal), so
 * a small block never cuts it, and clicks in it never reach the block under it.
 */
export default function DuplicateSession({ occ, onDone, compact }: { occ: SessionOccurrence; onDone: (count: number) => void; compact?: boolean }) {
  const { t } = useLang();
  const start = new Date(occ.startTime);
  const end = new Date(occ.endTime);
  const minutes = Math.round((end.getTime() - start.getTime()) / 60000);
  const [picked, setPicked] = useState<string[]>([]);
  const [from, setFrom] = useState(toTimeInput(start));
  const [to, setTo] = useState(toTimeInput(end));
  const [tod, setTod] = useState<TimeOfDay | "">(occ.timeOfDay ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const { open, setOpen, ref, toggle: togglePop, popProps } = useFloatingPop(POP_W, POP_H);

  const toggleOpen = (e: React.SyntheticEvent) => {
    setPicked([]);
    setFrom(toTimeInput(start));
    setTo(toTimeInput(end));
    setTod(occ.timeOfDay ?? "");
    setError(false);
    togglePop(e);
  };

  const week = startOfWeek(start);
  const weeks = [0, 1].map((w) => Array.from({ length: 7 }, (_, i) => addDays(week, w * 7 + i)));
  const toggle = (d: Date) => {
    const key = toDateInput(d);
    setPicked((p) => (p.includes(key) ? p.filter((x) => x !== key) : [...p, key]));
  };

  const save = async () => {
    const targets = picked.sort().map((date) => {
      if (occ.personal && tod) {
        const r = todRange(fromInputs(date, "00:00"), tod, minutes);
        return { startTime: r.start, endTime: r.end, timeOfDay: tod };
      }
      return { startTime: fromInputs(date, from), endTime: fromInputs(date, to) };
    });
    if (!targets.length || targets.some((x) => x.endTime <= x.startTime)) {
      setError(true);
      return;
    }
    setBusy(true);
    setError(false);
    try {
      await duplicateSession(occ.id, targets);
      setOpen(false);
      onDone(targets.length);
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  };

  const pop = (
    <div className="sd-pop dup-pop" role="dialog" {...popProps}>
          <b>{t("dup.title")}</b>
          <p>{t("dup.desc")}</p>
          {weeks.map((days, w) => (
            <div key={w} className="dup-week">
              <small>{w === 0 ? t("dup.thisWeek") : t("dup.nextWeek")}</small>
              <div className="dup-days">
                {days.map((d) => {
                  const key = toDateInput(d);
                  const on = picked.includes(key);
                  return (
                    <button key={key} type="button" className={`dup-day${on ? " on" : ""}${sameDay(d, start) ? " src" : ""}`} aria-pressed={on} onClick={() => toggle(d)} title={`${t(`day.full.${d.getDay()}`)} ${d.getDate()}.${d.getMonth() + 1}`}>
                      <b>{t(`day.short.${d.getDay()}`)}</b>
                      <span>{d.getDate()}.{d.getMonth() + 1}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
          {occ.personal && <TimeOfDayPicker value={tod} onChange={setTod} />}
          {!(occ.personal && tod) && (
            <div className="dup-time">
              <input type="time" value={from} onChange={(e) => setFrom(e.target.value)} />
              <span>–</span>
              <input type="time" value={to} onChange={(e) => setTo(e.target.value)} />
            </div>
          )}
          {error && <div className="bd-error">{t("board.error")}</div>}
          <div className="sd-pop-actions">
            <button className="bd-btn bd-btn-primary" disabled={busy || picked.length === 0} onClick={save}>
              {picked.length > 1 ? t("dup.doMany").replace("{n}", String(picked.length)) : t("dup.do")}
            </button>
            <button className="bd-link" onClick={() => setOpen(false)}>
              {t("sd.back")}
            </button>
          </div>
    </div>
  );

  return (
    <span className={compact ? "bd-dup" : "sd-rel"} ref={ref}>
      {compact ? (
        // a span: the day card it sits on is itself a <button>
        <span
          role="button"
          tabIndex={0}
          className={`bd-dup-btn${open ? " on" : ""}`}
          onClick={toggleOpen}
          onMouseDown={(e) => e.stopPropagation()}
          onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && toggleOpen(e)}
          title={t("dup.title")}
          aria-label={t("dup.title")}
          aria-expanded={open}
          draggable={false}
        >
          <CopyPlus size={13} />
        </span>
      ) : (
        <button className={`bd-icon-btn${open ? " on" : ""}`} onClick={toggleOpen} title={t("dup.title")} aria-label={t("dup.title")} aria-expanded={open}>
          <CopyPlus size={16} />
        </button>
      )}
      {open && createPortal(pop, document.body)}
    </span>
  );
}
