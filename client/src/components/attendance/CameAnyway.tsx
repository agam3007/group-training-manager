import { useState } from "react";
import { Plus } from "lucide-react";
import type { Athlete } from "@/shared/types";
import { useLang } from "@/i18n/LanguageContext";
import "./CameAnyway.css";

/**
 * Members who are not expected at this session (they come on other days): folded under the attendance list, each with
 * "came anyway", which puts them on the list marked present.
 */
export default function CameAnyway({ others, onAdd }: { others: Athlete[]; onAdd: (a: Athlete) => void }) {
  const { t } = useLang();
  const [open, setOpen] = useState(false);
  if (!others.length) return null;
  return (
    <div className="ca-box">
      <button className="ca-head" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
        {open ? "▾" : "▸"} {t("ad.awayTitle").replace("{n}", String(others.length))}
      </button>
      {open && (
        <div className="ca-list">
          {others.map((a) => (
            <div key={a.id} className="ca-row">
              <span>{a.name}</span>
              <button onClick={() => onAdd(a)}>
                <Plus size={14} /> {t("ad.cameAnyway")}
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
