import { useEffect, useMemo, useState } from "react";
import { Check, Copy, FileText, Printer, X } from "lucide-react";
import type { Facility, Group, SessionOccurrence, TrainingSnapshot } from "@/shared/types";
import { facilitiesApi } from "@/api/orgSettings";
import { getWeekNote } from "@/api/weekTools";
import { getAthleteGroupsByGroupId } from "@/api/athleteGroup";
import { getStaffList } from "@/api/staff";
import { comesTo } from "@/components/groups/AttendDays/attendDays";
import { workoutStepsToText } from "@/components/calendar/components/trainingPopup/utils";
import { useLang } from "@/i18n/LanguageContext";
import { addDays, fmtTime, toDateInput } from "./boardUtils";
import { divisionsFor, laneLabel, lanesOf, subgroupOf, SUBGROUP_COLORS } from "./splitUtils";

const dm = (d: Date) => `${d.getDate()}.${d.getMonth() + 1}`;

type T = (key: string) => string;

/** One level (or one lane of a level split per lane) of a session, and what it does. */
interface LevelRow {
  name: string;
  color: string;
  lanes: number[];
  people: string[];
  training?: TrainingSnapshot;
  /** the base workout at x % */
  scale?: number;
  /** the same workout as this earlier level */
  sameAs?: string;
  /** one lane of a level split per lane (its name already says the lane) */
  laneRow?: boolean;
  /** the level's instructor (a substitute for this session wins) */
  coach?: string;
}
export interface SessionLevels {
  rows: LevelRow[];
  /** athletes with no level: they do the first level's workout */
  loose: string[];
  /** every level does the same workout */
  allSame: boolean;
}

const sigOf = (r: LevelRow) => JSON.stringify([r.training?.steps ?? [], r.scale ?? 100]);

/** The levels of a session as the builder shows them: each level (or lane) with its lanes, its athletes today and its workout. */
function levelsOf(
  s: SessionOccurrence,
  group: Group | undefined,
  members: string[],
  nameOf: (id: string) => string,
  staffName: (id: string) => string | undefined,
  t: T
): SessionLevels | null {
  const division = divisionsFor(group?.divisions, s.plannedTraining, s.sports)[0];
  if (!division?.subgroups.length) return null;
  const split = s.split;
  // only the athletes expected at this session (some come only on some days)
  members = members.filter((a) => comesTo(group, split, a, s));
  const base = s.plannedTraining;
  const rows: LevelRow[] = [];
  division.subgroups.forEach((sub, i) => {
    const v = split?.variants.find((x) => x.divisionId === division.id && x.subgroupId === sub.id && !x.lane);
    const training = v?.mode === "replaced" ? v.training : base;
    const scale = v?.mode === "scaled" ? (v.scale ?? 100) : undefined;
    const lanes = lanesOf(sub, split);
    const people = members.filter((a) => subgroupOf(division, split, a)?.id === sub.id).map(nameOf);
    const color = sub.color ?? SUBGROUP_COLORS[i % SUBGROUP_COLORS.length];
    const subId = split?.levelCoaches?.[sub.id];
    const coach = (subId && staffName(subId)) || sub.coachName || undefined;
    if (split?.perLane?.includes(sub.id) && lanes.length > 1)
      lanes.forEach((n, k) => {
        const lv = k ? split.variants.find((x) => x.divisionId === division.id && x.subgroupId === sub.id && x.lane === n) : undefined;
        rows.push({ name: `${sub.name} · ${t("sb.lane")} ${n}`, laneRow: true, coach: k ? undefined : coach, color, lanes: [n], people: k ? [] : people, training: lv?.mode === "replaced" ? lv.training : training, scale: lv ? undefined : scale });
      });
    else rows.push({ name: sub.name, color, lanes, people, training, scale, coach });
  });
  rows.forEach((r, i) => {
    const same = rows.findIndex((o, k) => k < i && sigOf(o) === sigOf(r));
    if (same >= 0) r.sameAs = rows[same].name;
  });
  const loose = members.filter((a) => !subgroupOf(division, split, a)).map(nameOf);
  return { rows, loose, allSame: rows.every((r) => sigOf(r) === sigOf(rows[0])) };
}

/** A workout's lines: its title (when not the session's), description and sets. The notes are for the staff only. */
function workoutLines(tr: TrainingSnapshot, sessionTitle?: string): string[] {
  const out: string[] = [];
  if (tr.title && tr.title !== sessionTitle) out.push(tr.title);
  if (tr.description?.trim()) out.push(tr.description.trim());
  const steps = workoutStepsToText(tr.steps ?? []);
  if (steps) out.push(...steps.split("\n"));
  return out;
}

const levelHead = (r: LevelRow, t: T) =>
  [r.name, r.lanes.length && !r.laneRow ? `${r.lanes.length > 1 ? t("sb.lanes") : t("sb.lane")} ${laneLabel(r.lanes)}` : "", r.coach ? `👤 ${r.coach}` : ""].filter(Boolean).join(" · ");

/**
 * Where the session takes place, as the session window shows it: a place typed for this session, else its facility, else
 * the group's (a pool counts for swim sessions only).
 */
function placeOf(s: SessionOccurrence, group: Group | undefined, facilities: Facility[]): string {
  if (s.split?.place) return s.split.place;
  const sport = s.plannedTraining?.type ?? s.sports?.[0] ?? s.sport;
  const own = facilities.find((f) => f.id === group?.facilityId);
  const fallback = group?.facilityId && (sport === "swim" || (own && own.kind !== "pool")) ? group.facilityId : "";
  return facilities.find((f) => f.id === (s.split?.facilityId ?? fallback))?.name ?? "";
}

const SPORT_ICON: Record<string, string> = { swim: "🏊", run: "🏃", bike: "🚴" };
/** The session's sport(s): the slot's (a combined session has several), else its workout's, else the group's. */
function sportsText(s: SessionOccurrence, t: T): string {
  const list = s.sports?.length ? s.sports : [s.plannedTraining?.type ?? s.sport].filter(Boolean);
  return list.map((sp) => `${SPORT_ICON[sp as string] ?? ""} ${t(`dv.sport.${sp}`)}`.trim()).join(" + ");
}

/** Who coaches the session: a substitute for this session, else the responsible coach, else the instructor, else the group's coach. */
const coachOf = (s: SessionOccurrence) =>
  (s.staff?.find((x) => x.substitute) ?? s.staff?.find((x) => x.role === "responsible") ?? s.staff?.find((x) => x.role === "instructor"))?.name ?? s.coach ?? "";

/**
 * The week as plain text, ready to paste into WhatsApp (`*bold*` headings): per day, each session with its time,
 * and the full workout detail under it. Personal sessions are left out - this is what the group does.
 */
export function buildWeekText(opts: {
  t: T;
  title: string;
  weekStart: Date;
  sessions: SessionOccurrence[];
  note: string;
  showGroup: boolean;
  levels?: (s: SessionOccurrence) => SessionLevels | null;
  place?: (s: SessionOccurrence) => string;
}): string {
  const { t, title, weekStart, sessions, note, showGroup, levels, place } = opts;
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
      const head = `${fmtTime(s.startTime)}–${fmtTime(s.endTime)}${showGroup ? ` · ${s.groupName}` : ""}${s.title ? ` · ${s.title}` : ""}${coachOf(s) && s.status !== "cancelled" ? ` · 👤 ${coachOf(s)}` : ""}${place?.(s) && s.status !== "cancelled" ? ` · 📍 ${place(s)}` : ""}`;
      if (s.status === "cancelled") {
        lines.push(`❌ ${head} (${t("wx.cancelled")})`);
        continue;
      }
      lines.push(head);
      const lv = levels?.(s);
      const indent = (l: string[], pad: string) => l.map((x) => (x ? `${pad}${x}` : x));
      const who = (r: LevelRow) => (r.people.length ? `: ${r.people.join(", ")}` : "");
      if (lv && lv.allSame) {
        // one workout for everyone: the levels say who swims where
        const tr = lv.rows[0].training;
        lines.push(...(tr ? indent(workoutLines(tr, s.title), "   ") : [`   ${t("wx.noWorkout")}`]));
        for (const r of lv.rows) lines.push(`   ▸ ${levelHead(r, t)}${who(r)}`);
      } else if (lv) {
        for (const r of lv.rows) {
          lines.push(`   ▸ *${levelHead(r, t)}*${who(r)}`);
          if (r.sameAs) lines.push(`      ${t("wx.sameAs").replace("{l}", r.sameAs)}`);
          else if (r.scale) lines.push(`      ${t("wx.baseAt").replace("{p}", String(r.scale))}`);
          else lines.push(...(r.training ? indent(workoutLines(r.training, s.title), "      ") : [`      ${t("wx.noWorkout")}`]));
        }
      } else if (!s.plannedTraining) lines.push(`   ${t("wx.noWorkout")}`);
      else lines.push(...indent(workoutLines(s.plannedTraining, s.title), "   "));
      if (lv?.loose.length) lines.push(`   ▸ ${t("sb.noLevel")}: ${lv.loose.join(", ")} (${t("wx.looseDo").replace("{l}", lv.rows[0].name)})`);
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
body{font-family:"Segoe UI",Arial,sans-serif;color:#1e293b;font-size:13px;line-height:1.45;margin:0}
.day{break-after:page;page-break-after:always}
.day:last-child{break-after:auto;page-break-after:auto}
.hd{display:flex;justify-content:space-between;align-items:flex-end;border-bottom:3px solid #2563eb;padding-bottom:8px;margin-bottom:12px}
.hd h1{margin:0;font-size:26px;color:#1e3a8a}
.hd h1 small{font-size:15px;color:#475569;font-weight:600;margin-inline-start:10px}
.hd .wk{font-size:13px;font-weight:700;color:#64748b;text-align:end}
.note{background:#eff6ff;border-inline-start:4px solid #2563eb;padding:6px 10px;margin-bottom:12px;border-radius:4px;font-weight:600}
.s{border:1px solid #cbd5e1;border-inline-start:6px solid var(--c,#2563eb);border-radius:8px;padding:10px 12px;margin-bottom:14px;break-inside:avoid}
.s.x{opacity:.55}
.sh{display:flex;flex-wrap:wrap;align-items:baseline;gap:4px 14px;margin-bottom:6px}
.tm{font-weight:800;font-size:16px;direction:ltr;unicode-bidi:plaintext}
.ti{font-weight:800;font-size:15px;color:#1e3a8a}
.gr{font-size:12px;color:#475569;font-weight:600}
.ph{font-size:10.5px;font-weight:800;color:#2563eb;margin-top:6px;text-transform:uppercase;letter-spacing:.3px}
.ln{white-space:pre-wrap;direction:ltr;text-align:start;unicode-bidi:plaintext}
.ds{color:#475569;margin-top:3px}
.em{color:#94a3b8;font-style:italic;margin-top:3px}
.bad{color:#b91c1c;font-weight:700;margin-top:3px}
.lvs{display:grid;grid-template-columns:repeat(auto-fit,minmax(210px,1fr));gap:10px;margin-top:6px}
.lv{border:1px solid #e2e8f0;border-top:4px solid var(--lc,#94a3b8);background:#f8fafc;border-radius:6px;padding:6px 9px;break-inside:avoid}
.lv.loose{border-top-style:dashed}
.lh{font-weight:800;font-size:13px;color:#0f172a}
.pp{font-size:11px;color:#64748b;margin-top:1px}
.chips{display:flex;flex-wrap:wrap;gap:8px;margin-top:8px}
.chips .lv{flex:1 1 200px}
`;

/** A workout's description and sets as print lines (set headers as small labels). */
function workoutHtml(tr: TrainingSnapshot, lang: "he" | "en"): string {
  let out = "";
  if (tr.description?.trim()) out += `<div class="ds">${esc(tr.description.trim())}</div>`;
  for (const line of workoutStepsToText(tr.steps ?? []).split("\n")) {
    const m = /^([A-Z0-9]+):$/.exec(line.trim());
    if (m) out += `<div class="ph">${esc(SET_LABELS[m[1].toLowerCase()]?.[lang] ?? m[1])}</div>`;
    else if (line.trim()) out += `<div class="ln">${esc(line)}</div>`;
  }
  return out;
}

function sessionHtml(s: SessionOccurrence, t: T, lang: "he" | "en", showGroup: boolean, lv: SessionLevels | null, where: string): string {
  const cancelled = s.status === "cancelled";
  const tr = s.plannedTraining;
  const levelBox = (r: LevelRow, inner: string) =>
    `<div class="lv" style="--lc:${esc(r.color)}"><div class="lh">${esc(levelHead(r, t))}</div>${r.people.length ? `<div class="pp">${esc(r.people.join(", "))}</div>` : ""}${inner}</div>`;
  const loose = !cancelled && lv?.loose.length ? `<div class="lv loose"><div class="lh">${esc(t("sb.noLevel"))}</div><div class="pp">${esc(lv.loose.join(", "))} · ${esc(t("wx.looseDo").replace("{l}", lv.rows[0].name))}</div></div>` : "";
  let body = "";
  if (cancelled) body = `<div class="bad">❌ ${esc(t("wx.cancelled"))}</div>`;
  else if (lv && lv.allSame) {
    // one workout for everyone, then who swims where
    const first = lv.rows[0].training;
    body = (first ? workoutHtml(first, lang) : `<div class="em">${esc(t("wx.noWorkout"))}</div>`) + `<div class="chips">${lv.rows.map((r) => levelBox(r, "")).join("")}${loose}</div>`;
  } else if (lv) {
    // a column per level, side by side
    const boxes = lv.rows.map((r) =>
      levelBox(
        r,
        r.sameAs
          ? `<div class="em">${esc(t("wx.sameAs").replace("{l}", r.sameAs))}</div>`
          : r.scale
            ? `<div class="em">${esc(t("wx.baseAt").replace("{p}", String(r.scale)))}</div>`
            : r.training
              ? workoutHtml(r.training, lang)
              : `<div class="em">${esc(t("wx.noWorkout"))}</div>`
      )
    );
    body = `<div class="lvs">${boxes.join("")}${loose}</div>`;
  } else if (!tr) body = `<div class="em">${esc(t("wx.noWorkout"))}</div>`;
  else body = workoutHtml(tr, lang);
  const name = tr?.title && tr.title !== s.title && !(lv && !lv.allSame) ? [s.title, tr.title].filter(Boolean).join(" · ") : s.title || (lv && !lv.allSame ? "" : tr?.title) || "";
  const coach = cancelled ? "" : coachOf(s);
  return `<div class="s${cancelled ? " x" : ""}" style="--c:${esc(s.groupColor || "#2563eb")}">
<div class="sh"><span class="tm">${fmtTime(s.startTime)}–${fmtTime(s.endTime)}</span>${name ? `<span class="ti">${esc(name)}</span>` : ""}${showGroup ? `<span class="gr">${esc(s.groupName)}</span>` : ""}${sportsText(s, t) ? `<span class="gr">${esc(sportsText(s, t))}</span>` : ""}${coach ? `<span class="gr">👤 ${esc(coach)}</span>` : ""}${where && !cancelled ? `<span class="gr">📍 ${esc(where)}</span>` : ""}</div>
${body}</div>`;
}

/** A designed print view (also "Save as PDF" from the browser's print dialog): a page per training day. */
function printWeek(opts: {
  t: T;
  lang: "he" | "en";
  title: string;
  weekStart: Date;
  sessions: SessionOccurrence[];
  note: string;
  showGroup: boolean;
  levels: (s: SessionOccurrence) => SessionLevels | null;
  place: (s: SessionOccurrence) => string;
}) {
  const { t, lang, title, weekStart, sessions, note, showGroup, levels, place } = opts;
  const group = sessions.filter((s) => !s.personal).sort((a, b) => a.startTime.localeCompare(b.startTime));
  const days = Array.from({ length: 7 }, (_, i) => addDays(weekStart, i))
    .map((d) => ({ d, items: group.filter((s) => toDateInput(new Date(s.startTime)) === toDateInput(d)) }))
    .filter((x) => x.items.length > 0);
  const week = `${dm(weekStart)} – ${dm(addDays(weekStart, 6))}`;
  const pages = days.length
    ? days
        .map(
          (x, i) => `<section class="day">
<div class="hd"><h1>${esc(t(`day.full.${x.d.getDay()}`))} ${dm(x.d)}<small>${esc(title)}</small></h1><div class="wk">${week}</div></div>
${i === 0 && note.trim() ? `<div class="note">📌 ${esc(note.trim())}</div>` : ""}${x.items.map((s) => sessionHtml(s, t, lang, showGroup, levels(s), place(s))).join("")}</section>`
        )
        .join("")
    : `<section class="day"><div class="hd"><h1>${esc(title)}</h1><div class="wk">${week}</div></div><p>${esc(t("wx.noSessions"))}</p></section>`;
  const dir = lang === "he" ? "rtl" : "ltr";
  const w = window.open("", "_blank");
  if (!w) return;
  w.document.write(`<!doctype html><html dir="${dir}" lang="${lang}"><head><meta charset="utf-8"><title>${esc(title)}</title><style>${PRINT_CSS}</style></head><body>${pages}</body></html>`);
  w.document.close();
  w.focus();
  setTimeout(() => w.print(), 250);
}

export default function WeekExportDialog({
  groupId,
  groupName,
  weekStart,
  sessions,
  groups,
  athletes,
  onClose,
}: {
  groupId: string;
  groupName: string;
  weekStart: Date;
  sessions: SessionOccurrence[];
  groups: Group[];
  athletes: { id: string; name: string }[];
  onClose: () => void;
}) {
  const { t, lang } = useLang();
  // the members of every group that splits into levels this week (who is in which level)
  const [members, setMembers] = useState<Record<string, string[]> | null>(null);
  const splitGroups = useMemo(
    () => [...new Set(sessions.filter((s) => !s.personal && groups.find((g) => g.id === s.groupId)?.divisions?.length).map((s) => s.groupId))].sort().join(","),
    [sessions, groups]
  );
  useEffect(() => {
    let live = true;
    const ids = splitGroups ? splitGroups.split(",") : [];
    Promise.all(ids.map((id) => getAthleteGroupsByGroupId(id).then((l: { athleteId: string }[]) => [id, l.map((x) => x.athleteId)] as const).catch(() => [id, [] as string[]] as const))).then(
      (pairs) => live && setMembers(Object.fromEntries(pairs))
    );
    return () => {
      live = false;
    };
  }, [splitGroups]);
  // staff names: a level's substitute instructor is kept by id
  const [staff, setStaff] = useState<{ id: string; name: string }[]>([]);
  useEffect(() => {
    getStaffList()
      .then(setStaff)
      .catch(() => setStaff([]));
  }, []);
  const levels = useMemo(() => {
    const nameOf = (id: string) => athletes.find((a) => a.id === id)?.name ?? "";
    const staffName = (id: string) => staff.find((x) => x.id === id)?.name;
    return (s: SessionOccurrence) => levelsOf(s, groups.find((g) => g.id === s.groupId), members?.[s.groupId] ?? [], nameOf, staffName, t);
  }, [groups, members, athletes, staff, t]);
  // facilities: where each session takes place
  const [facilities, setFacilities] = useState<Facility[]>([]);
  useEffect(() => {
    facilitiesApi
      .all()
      .then(setFacilities)
      .catch(() => setFacilities([]));
  }, []);
  const place = useMemo(() => (s: SessionOccurrence) => placeOf(s, groups.find((g) => g.id === s.groupId), facilities), [groups, facilities]);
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
    () => (note === null || members === null ? "" : buildWeekText({ t, title: groupName || t("wx.allGroups"), weekStart, sessions, note, showGroup: !groupId, levels, place })),
    [t, groupName, weekStart, sessions, note, groupId, members, levels, place]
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
          <button className="bd-btn bd-btn-primary" onClick={copy} disabled={note === null || members === null}>
            {copied ? <Check size={14} /> : <Copy size={14} />} {copied ? t("wx.copied") : t("wx.copy")}
          </button>
          <button className="bd-btn" onClick={() => printWeek({ t, lang, title: groupName || t("wx.allGroups"), weekStart, sessions, note: note ?? "", showGroup: !groupId, levels, place })} disabled={note === null || members === null}>
            <Printer size={14} /> {t("wx.print")}
          </button>
        </div>
      </div>
    </div>
  );
}
