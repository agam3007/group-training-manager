import { useEffect, useMemo, useState } from "react";
import { Check, Copy, FileText, Printer, X } from "lucide-react";
import type { SessionOccurrence } from "@/shared/types";
import { getWeekNote } from "@/api/weekTools";
import { workoutStepsToText } from "@/components/calendar/components/trainingPopup/utils";
import { useLang } from "@/i18n/LanguageContext";
import { addDays, fmtTime, toDateInput } from "./boardUtils";

const dm = (d: Date) => `${d.getDate()}.${d.getMonth() + 1}`;

type T = (key: string) => string;

/**
 * The week as plain text, ready to paste into WhatsApp (`*bold*` headings): per day, each session with its time,
 * and the full workout detail under it. Personal sessions are left out - this is what the group does.
 */
export function buildWeekText(opts: { t: T; title: string; weekStart: Date; sessions: SessionOccurrence[]; note: string; showGroup: boolean }): string {
  const { t, title, weekStart, sessions, note, showGroup } = opts;
  const lines: string[] = [`*${title} · ${dm(weekStart)}–${dm(addDays(weekStart, 6))}*`];
  if (note.trim()) lines.push("", `📌 ${note.trim()}`);

  const group = sessions.filter((s) => !s.personal).sort((a, b) => a.startTime.localeCompare(b.startTime));
  if (group.length === 0) lines.push("", t("wx.noSessions"));

  for (let i = 0; i < 7; i++) {
    const day = addDays(weekStart, i);
    const key = toDateInput(day);
    const items = group.filter((s) => toDateInput(new Date(s.startTime)) === key);
    if (items.length === 0) continue;
    lines.push("", `*${t(`day.full.${day.getDay()}`)} ${dm(day)}*`);
    for (const s of items) {
      const head = `${fmtTime(s.startTime)}–${fmtTime(s.endTime)}${showGroup ? ` · ${s.groupName}` : ""}${s.title ? ` · ${s.title}` : ""}`;
      if (s.status === "cancelled") {
        lines.push(`❌ ${head} (${t("wx.cancelled")})`);
        continue;
      }
      lines.push(head);
      const tr = s.plannedTraining;
      if (!tr) {
        lines.push(`   ${t("wx.noWorkout")}`);
        continue;
      }
      if (tr.title && tr.title !== s.title) lines.push(`   ${tr.title}`);
      if (tr.description?.trim()) lines.push(`   ${tr.description.trim()}`);
      const steps = workoutStepsToText(tr.steps ?? []);
      if (steps) lines.push(...steps.split("\n").map((l) => (l ? `   ${l}` : l)));
      if (tr.notes?.trim()) lines.push(`   ${tr.notes.trim()}`);
    }
  }
  return lines.join("\n").replace(/\n{3,}/g, "\n\n");
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

const SET_LABELS: Record<string, { he: string; en: string }> = {
  warmup: { he: "חימום", en: "Warm-up" },
  main: { he: "סט עיקרי", en: "Main set" },
  technique: { he: "טכניקה", en: "Technique" },
  cooldown: { he: "שחרור", en: "Cool-down" },
  drill: { he: "תרגילים", en: "Drills" },
  steady: { he: "קצב קבוע", en: "Steady" },
  interval2: { he: "אינטרוולים", en: "Intervals" },
  interval3: { he: "אינטרוולים", en: "Intervals" },
  rampup: { he: "עלייה הדרגתית", en: "Ramp up" },
  rampdown: { he: "ירידה הדרגתית", en: "Ramp down" },
};

const PRINT_CSS = `
@page{size:A4 landscape;margin:12mm}
*{box-sizing:border-box}
body{font-family:"Segoe UI",Arial,sans-serif;color:#1e293b;font-size:12px;line-height:1.45;margin:0}
.hd{display:flex;justify-content:space-between;align-items:flex-end;border-bottom:3px solid #2563eb;padding-bottom:8px;margin-bottom:10px}
.hd h1{margin:0;font-size:22px;color:#1e3a8a}
.hd .wk{font-size:14px;font-weight:700;color:#475569}
.note{background:#eff6ff;border-inline-start:4px solid #2563eb;padding:6px 10px;margin-bottom:10px;border-radius:4px;font-weight:600}
table{width:100%;border-collapse:separate;border-spacing:6px 0;table-layout:fixed}
th{background:#2563eb;color:#fff;padding:7px 8px;font-size:13px;border-radius:6px 6px 0 0;text-align:center}
th small{display:block;font-weight:400;opacity:.85;font-size:11px}
td{vertical-align:top;background:#f8fafc;border:1px solid #e2e8f0;border-top:0;padding:6px}
.s{background:#fff;border:1px solid #cbd5e1;border-inline-start:4px solid var(--c,#2563eb);border-radius:6px;padding:6px 8px;margin-bottom:8px;break-inside:avoid}
.s.x{opacity:.55}
.tm{font-weight:800;font-size:12px;direction:ltr;unicode-bidi:plaintext}
.ti{font-weight:700;color:#1e3a8a}
.gr{font-size:10px;color:#64748b}
.ph{font-size:10px;font-weight:800;color:#2563eb;margin-top:5px;text-transform:uppercase;letter-spacing:.3px}
.ln{white-space:pre-wrap;direction:ltr;text-align:start;unicode-bidi:plaintext}
.ds{color:#475569;margin-top:3px}
.em{color:#94a3b8;font-style:italic;margin-top:3px}
.bad{color:#b91c1c;font-weight:700;margin-top:3px}
`;

function sessionHtml(s: SessionOccurrence, t: T, lang: "he" | "en", showGroup: boolean): string {
  const cancelled = s.status === "cancelled";
  const tr = s.plannedTraining;
  let body = "";
  if (cancelled) body = `<div class="bad">❌ ${esc(t("wx.cancelled"))}</div>`;
  else if (!tr) body = `<div class="em">${esc(t("wx.noWorkout"))}</div>`;
  else {
    if (tr.description?.trim()) body += `<div class="ds">${esc(tr.description.trim())}</div>`;
    for (const line of workoutStepsToText(tr.steps ?? []).split("\n")) {
      const m = /^([A-Z0-9]+):$/.exec(line.trim());
      if (m) body += `<div class="ph">${esc(SET_LABELS[m[1].toLowerCase()]?.[lang] ?? m[1])}</div>`;
      else if (line.trim()) body += `<div class="ln">${esc(line)}</div>`;
    }
    if (tr.notes?.trim()) body += `<div class="ds">${esc(tr.notes.trim())}</div>`;
  }
  const name = tr?.title && tr.title !== s.title ? [s.title, tr.title].filter(Boolean).join(" · ") : s.title || tr?.title || "";
  return `<div class="s${cancelled ? " x" : ""}" style="--c:${esc(s.groupColor || "#2563eb")}">
<div class="tm">${fmtTime(s.startTime)}–${fmtTime(s.endTime)}</div>
${name ? `<div class="ti">${esc(name)}</div>` : ""}
${showGroup ? `<div class="gr">${esc(s.groupName)}</div>` : ""}${s.coach ? `<div class="gr">${esc(s.coach)}</div>` : ""}
${body}</div>`;
}

/** A designed print view (also "Save as PDF" from the browser's print dialog): a column per training day. */
function printWeek(opts: { t: T; lang: "he" | "en"; title: string; weekStart: Date; sessions: SessionOccurrence[]; note: string; showGroup: boolean }) {
  const { t, lang, title, weekStart, sessions, note, showGroup } = opts;
  const group = sessions.filter((s) => !s.personal).sort((a, b) => a.startTime.localeCompare(b.startTime));
  const days = Array.from({ length: 7 }, (_, i) => addDays(weekStart, i))
    .map((d) => ({ d, items: group.filter((s) => toDateInput(new Date(s.startTime)) === toDateInput(d)) }))
    .filter((x) => x.items.length > 0);
  const table = days.length
    ? `<table><thead><tr>${days.map((x) => `<th>${esc(t(`day.full.${x.d.getDay()}`))}<small>${dm(x.d)}</small></th>`).join("")}</tr></thead>
<tbody><tr>${days.map((x) => `<td>${x.items.map((s) => sessionHtml(s, t, lang, showGroup)).join("")}</td>`).join("")}</tr></tbody></table>`
    : `<p>${esc(t("wx.noSessions"))}</p>`;
  const dir = lang === "he" ? "rtl" : "ltr";
  const w = window.open("", "_blank");
  if (!w) return;
  w.document.write(`<!doctype html><html dir="${dir}" lang="${lang}"><head><meta charset="utf-8"><title>${esc(title)}</title><style>${PRINT_CSS}</style></head><body>
<div class="hd"><h1>${esc(title)}</h1><div class="wk">${dm(weekStart)} – ${dm(addDays(weekStart, 6))}</div></div>
${note.trim() ? `<div class="note">📌 ${esc(note.trim())}</div>` : ""}${table}</body></html>`);
  w.document.close();
  w.focus();
  setTimeout(() => w.print(), 250);
}

export default function WeekExportDialog({
  groupId,
  groupName,
  weekStart,
  sessions,
  onClose,
}: {
  groupId: string;
  groupName: string;
  weekStart: Date;
  sessions: SessionOccurrence[];
  onClose: () => void;
}) {
  const { t, lang } = useLang();
  const week = toDateInput(weekStart);
  const [note, setNote] = useState<string | null>(groupId ? null : "");
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!groupId) return;
    let live = true;
    getWeekNote(groupId, week)
      .then((r) => live && setNote(r.text))
      .catch(() => live && setNote(""));
    return () => {
      live = false;
    };
  }, [groupId, week]);

  const text = useMemo(
    () => (note === null ? "" : buildWeekText({ t, title: groupName || t("wx.allGroups"), weekStart, sessions, note, showGroup: !groupId })),
    [t, groupName, weekStart, sessions, note, groupId]
  );
  const [draft, setDraft] = useState<string | null>(null);
  const value = draft ?? text;

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value);
    } catch {
      const ta = document.createElement("textarea");
      ta.value = value;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      ta.remove();
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="bd-overlay" onMouseDown={onClose}>
      <div className="bd-dialog bd-copy" onMouseDown={(e) => e.stopPropagation()} role="dialog" aria-modal="true">
        <div className="bd-dlg-head">
          <FileText size={20} className="bd-dlg-icon" />
          <div className="bd-dlg-title">
            {t("wx.title")} · {groupName || t("wx.allGroups")}
          </div>
          <button className="bd-btn bd-btn-icon" onClick={onClose} aria-label={t("board.close")}>
            <X size={16} />
          </button>
        </div>
        <p className="bd-muted">{t("wx.hint")}</p>
        <textarea
          className="bd-text"
          style={{ width: "100%", minHeight: 320, fontFamily: "inherit", lineHeight: 1.5, resize: "vertical" }}
          dir={lang === "he" ? "rtl" : "ltr"}
          value={value}
          onChange={(e) => setDraft(e.target.value)}
        />
        <div className="bd-dlg-actions">
          <button className="bd-btn bd-btn-primary" onClick={copy} disabled={note === null}>
            {copied ? <Check size={14} /> : <Copy size={14} />} {copied ? t("wx.copied") : t("wx.copy")}
          </button>
          <button className="bd-btn" onClick={() => printWeek({ t, lang, title: groupName || t("wx.allGroups"), weekStart, sessions, note: note ?? "", showGroup: !groupId })} disabled={note === null}>
            <Printer size={14} /> {t("wx.print")}
          </button>
        </div>
      </div>
    </div>
  );
}
