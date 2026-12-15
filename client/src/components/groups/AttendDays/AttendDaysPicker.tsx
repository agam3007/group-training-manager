import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { CalendarDays } from "lucide-react";
import { useLang } from "@/i18n/LanguageContext";
import { dayShort, daysText } from "./attendDays";
import "./AttendDays.css";

interface Props {
  /** the athlete's days; undefined = every session */
  days: number[] | undefined;
  /** the days the group trains on */
  groupDays: number[];
  onChange: (days: number[] | undefined) => void;
  /** show nothing but an icon when the athlete comes to every session */
  quiet?: boolean;
  disabled?: boolean;
  /** more actions at the bottom of the window (e.g. one-time changes in a session) */
  extra?: ReactNode;
}

/**
 * Which days an athlete comes on: a small button ("every session" / "Mon only" / "Mon, Thu") that opens the group's days
 * to tick. A day the group no longer trains on stays visible (marked) until it is taken off.
 */
export default function AttendDaysPicker({ days, groupDays, onChange, quiet, disabled, extra }: Props) {
  const { t, dir } = useLang();
  const [open, setOpen] = useState(false);
  // fixed on the screen, so a scrolling list around the button does not cut the window
  const [at, setAt] = useState<CSSProperties>({});
  const openAt = () => {
    const r = ref.current?.getBoundingClientRect();
    if (r) {
      const below = window.innerHeight - r.bottom > 260;
      setAt({
        position: "fixed",
        ...(below ? { top: r.bottom + 4 } : { bottom: window.innerHeight - r.top + 4 }),
        // the button usually ends a row: the window opens back toward the row's start, so it stays over the row
        ...(dir === "rtl" ? { left: Math.max(8, Math.min(r.left, window.innerWidth - 310)) } : { right: Math.max(8, Math.min(window.innerWidth - r.right, window.innerWidth - 310)) }),
      });
    }
    setOpen((o) => !o);
  };
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [open]);

  const stale = (days ?? []).filter((d) => !groupDays.includes(d));
  const shown = [...groupDays, ...stale].sort((a, b) => a - b);
  const label = days ? (days.length === 1 ? t("ad.only").replace("{d}", dayShort(days[0], t)) : daysText(days, t)) : t("ad.every");
  const toggle = (d: number) => {
    const cur = days ?? groupDays;
    const next = cur.includes(d) ? cur.filter((x) => x !== d) : [...cur, d];
    onChange(next.length ? next.sort((a, b) => a - b) : undefined);
  };

  return (
    <span className="ad-wrap" ref={ref} onClick={(e) => e.stopPropagation()}>
      <button
        type="button"
        className={`ad-btn${days ? " some" : ""}${stale.length ? " stale" : ""}${quiet && !days ? " quiet" : ""}`}
        onClick={openAt}
        disabled={disabled}
        title={stale.length ? t("ad.staleHint") : t("ad.title")}
        aria-label={t("ad.title")}
        aria-expanded={open}
      >
        <CalendarDays size={12} />
        {(!quiet || days) && <span>{label}</span>}
      </button>
      {open && (
        <div className="ad-pop" style={at} role="dialog" aria-label={t("ad.title")}>
          <span className="ad-pop-h">{t("ad.title")}</span>
          <div className="ad-days">
            {shown.map((d) => (
              <button
                key={d}
                type="button"
                className={`${(days ?? groupDays).includes(d) ? "on" : ""}${stale.includes(d) ? " stale" : ""}`}
                onClick={() => toggle(d)}
                title={stale.includes(d) ? t("ad.notGroupDay") : undefined}
              >
                {dayShort(d, t)}
              </button>
            ))}
          </div>
          {!groupDays.length && <small className="ad-empty">{t("ad.noSchedule")}</small>}
          <label className="ad-every">
            <input type="checkbox" checked={!days} onChange={(e) => onChange(e.target.checked ? undefined : groupDays.slice(0, 1))} />
            {t("ad.every")}
          </label>
          <small className="ad-hint">{t("ad.permanentHint")}</small>
          {extra && <div className="ad-extra">{extra}</div>}
        </div>
      )}
    </span>
  );
}
