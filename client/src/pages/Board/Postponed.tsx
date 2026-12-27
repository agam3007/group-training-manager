import { CornerUpLeft, Redo2 } from "lucide-react";
import type { SessionOccurrence } from "@/shared/types";
import { useLang } from "@/i18n/LanguageContext";
import { fmtTime } from "./boardUtils";

/**
 * A session missed at its time and moved after that (missed, then postponed: `postponedFrom`, set by the server).
 * Where it now takes place it carries a tag; where it was missed, a faded placeholder ("ghost") says where it went.
 */

/** the placeholder at the missed time: drawn like a session there, opens the real one */
export type Ghost = SessionOccurrence & { ghostOf: SessionOccurrence };
export const isGhost = (o: SessionOccurrence): o is Ghost => "ghostOf" in o;

/** placeholders for the sessions missed between `from` and `to` (the real sessions may now be in another week) */
export function ghostsOf(list: SessionOccurrence[], from: Date, to: Date): Ghost[] {
  const out: Ghost[] = [];
  for (const occ of list) {
    if (!occ.postponedFrom || occ.status === "cancelled") continue;
    const start = new Date(occ.postponedFrom);
    if (start < from || start >= to) continue;
    const length = new Date(occ.endTime).getTime() - new Date(occ.startTime).getTime();
    out.push({ ...occ, id: `ghost:${occ.id}`, startTime: start.toISOString(), endTime: new Date(start.getTime() + length).toISOString(), ghostOf: occ });
  }
  return out;
}

/** "Tue 22.12" (+ the hour for a session that has one) */
function dayText(iso: string, t: (k: string) => string, withTime: boolean) {
  const d = new Date(iso);
  const day = t(`day.short.${d.getDay()}`);
  // a one-letter Hebrew day name is written with a geresh (ג׳); the English one letter is ambiguous (Tue / Thu): "Tue"
  const dayName = /^[א-ת]$/.test(day) ? `${day}׳` : t(`day.full.${d.getDay()}`).slice(0, 3);
  return `${dayName} ${d.getDate()}.${d.getMonth() + 1}${withTime ? ` ${fmtTime(iso)}` : ""}`;
}

/** on the session where it takes place now: where it was missed */
export function PostponedTag({ occ }: { occ: SessionOccurrence }) {
  const { t } = useLang();
  if (!occ.postponedFrom) return null;
  const text = t("pp.from").replace("{d}", dayText(occ.postponedFrom, t, false));
  return (
    <span className="bd-tag bd-tag-pp" title={t("pp.fromHint")}>
      <CornerUpLeft size={10} /> {text}
    </span>
  );
}

/** the placeholder's text: where the session went */
export function ghostText(g: Ghost, t: (k: string) => string) {
  return t("pp.to").replace("{d}", dayText(g.ghostOf.startTime, t, !g.ghostOf.timeOfDay));
}

/** the placeholder in a list (day cards, the strip of sessions with no hour) */
export function GhostItem({ g, onOpen, className }: { g: Ghost; onOpen: (occ: SessionOccurrence) => void; className: string }) {
  const { t } = useLang();
  return (
    <button type="button" className={`${className} bd-pp-ghost`} onClick={() => onOpen(g.ghostOf)} title={t("pp.ghostHint")}>
      <span className="bd-pp-ghost-name">{g.title || g.groupName}</span>
      <span className="bd-pp-ghost-to">
        <Redo2 size={12} /> {ghostText(g, t)}
      </span>
    </button>
  );
}
