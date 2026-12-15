import { useEffect, useRef, useState } from "react";
import { Pencil, UserRound } from "lucide-react";
import { useLang } from "@/i18n/LanguageContext";

export interface StaffOption {
  id: string;
  name: string;
}

interface Props {
  /** who coaches by default (the group's assignment, or the level's instructor) */
  fallback?: StaffOption;
  /** a substitute for this session only */
  substitute?: string;
  staff: StaffOption[];
  /** null = back to the default coach */
  onPick: (staffId: string | null) => void;
  /** what is being coached, for the popover's title ("the session", a level's name) */
  what: string;
  small?: boolean;
}

/**
 * Who coaches, for this session only: the default comes from the group (staff assignments, a level's instructor); a pick
 * here is a substitute for this one session and the default stays as it is.
 */
export default function CoachPicker({ fallback, substitute, staff, onPick, what, small }: Props) {
  const { t } = useLang();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [open]);

  const sub = substitute ? staff.find((s) => s.id === substitute) : undefined;
  const current = sub ?? fallback;
  const pick = (id: string | null) => {
    setOpen(false);
    onPick(id && id === fallback?.id ? null : id);
  };

  return (
    <span className="cp-wrap" ref={ref} onClick={(e) => e.stopPropagation()}>
      <button
        className={`cp-btn${small ? " small" : ""}${sub ? " sub" : ""}${current ? "" : " none"}`}
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        title={sub && fallback ? t("cp.insteadOf").replace("{c}", fallback.name) : t("cp.who").replace("{w}", what)}
      >
        <UserRound size={small ? 11 : 13} />
        <span>{current?.name ?? t("cp.none")}</span>
        {sub && <em>{t("cp.today")}</em>}
        <Pencil size={small ? 9 : 11} />
      </button>
      {open && (
        <div className="cp-pop" role="dialog" aria-label={t("cp.who").replace("{w}", what)}>
          <span className="cp-pop-h">{t("cp.who").replace("{w}", what)}</span>
          <div className="cp-list">
            {staff.map((s) => (
              <button key={s.id} className={current?.id === s.id ? "on" : ""} onClick={() => pick(s.id)}>
                {s.name}
                {s.id === fallback?.id && <small>{t("cp.default")}</small>}
              </button>
            ))}
            {!staff.length && <small className="cp-empty">{t("cp.noStaff")}</small>}
          </div>
          <div className="cp-foot">
            <span>{t("cp.onlyToday")}</span>
            {sub && (
              <button className="bd-link" onClick={() => pick(null)}>
                {fallback ? t("cp.backTo").replace("{c}", fallback.name) : t("cp.clear")}
              </button>
            )}
          </div>
        </div>
      )}
    </span>
  );
}
