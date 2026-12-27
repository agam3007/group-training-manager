import { useEffect, useState } from "react";
import { Copy, History, Pencil, X } from "lucide-react";
import type { CopyResult, Group, WeekTemplate } from "@/shared/types";
import { applyTemplate, copyPreviousWeek, copyWeek, deleteTemplate, getTemplates, getWeekNote, saveTemplate, setWeekNote } from "@/api/weekTools";
import { useLang } from "@/i18n/LanguageContext";
import { addDays, toDateInput } from "./boardUtils";

const pad = (n: number) => String(n).padStart(2, "0");

/**
 * The strip under the season bar (wireframe weekly-plan): the group's fixed schedule with a link to edit it,
 * and the week note (shown here; the athlete side will show it after publishing).
 */
export function WeekMeta({ group, weekStart, onEditSchedule }: { group: Group; weekStart: Date; onEditSchedule: () => void }) {
  const { t } = useLang();
  const week = toDateInput(weekStart);
  const [note, setNote] = useState("");
  const [draft, setDraft] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);

  useEffect(() => {
    let live = true;
    setDraft(null);
    getWeekNote(group.id, week)
      .then((r) => live && setNote(r.text))
      .catch(() => live && setNote(""));
    return () => {
      live = false;
    };
  }, [group.id, week]);

  const slots = [...(group.schedule ?? [])].sort((a, b) => a.day - b.day || a.start.hour - b.start.hour);

  const save = async () => {
    if (draft === null) return;
    setBusy(true);
    setError(false);
    try {
      setNote((await setWeekNote(group.id, week, draft)).text);
      setDraft(null);
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="bd-meta">
      <div className="bd-meta-row">
        <b>{t("wt.fixed")}</b>
        <span>
          {slots.length === 0
            ? t("wt.noFixed")
            : slots.map((s) => `${t(`day.short.${s.day}`)} ${pad(s.start.hour)}:${pad(s.start.min)}`).join(" · ")}
        </span>
        <button className="bd-link" onClick={onEditSchedule}>
          <Pencil size={12} /> {t("wt.edit")}
        </button>
      </div>
      <div className="bd-meta-row">
        <b>{t("wt.note")}</b>
        {draft === null ? (
          <>
            <span className={note ? "" : "bd-muted"}>{note || t("wt.noNote")}</span>
            <button className="bd-link" onClick={() => setDraft(note)}>
              <Pencil size={12} /> {t("wt.edit")}
            </button>
          </>
        ) : (
          <>
            <input className="bd-text" autoFocus value={draft} placeholder={t("wt.notePlaceholder")} onChange={(e) => setDraft(e.target.value)} onKeyDown={(e) => e.key === "Enter" && save()} />
            <button className="bd-btn bd-btn-primary" disabled={busy} onClick={save}>
              {t("common.save")}
            </button>
            <button className="bd-btn" onClick={() => setDraft(null)}>
              {t("board.close")}
            </button>
            {error && <span className="bd-muted">{t("pub.failed")}</span>}
          </>
        )}
      </div>
    </div>
  );
}

/**
 * Copy / apply (WPLAN-15): this week of the group into the following weeks and / or other groups (with a volume
 * factor), and week templates (save this week, apply a saved one here).
 */
export function CopyWeekDialog({ group, groups, weekStart, onClose, onDone }: { group: Group; groups: Group[]; weekStart: Date; onClose: () => void; onDone: () => void }) {
  const { t } = useLang();
  const week = toDateInput(weekStart);
  const [weeksAhead, setWeeksAhead] = useState(0);
  const [others, setOthers] = useState<Set<string>>(new Set());
  const [scale, setScale] = useState(100);
  const [overwrite, setOverwrite] = useState(false);
  const [name, setName] = useState("");
  const [templates, setTemplates] = useState<WeekTemplate[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const [result, setResult] = useState<CopyResult | null>(null);

  const loadTemplates = () => getTemplates().then(setTemplates).catch(() => setTemplates([]));
  useEffect(() => {
    loadTemplates();
  }, []);

  const run = async (fn: () => Promise<CopyResult | unknown>, isCopy = false) => {
    setBusy(true);
    setError(false);
    try {
      const r = await fn();
      if (isCopy) {
        setResult(r as CopyResult);
        onDone();
      }
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  };

  const toggle = (id: string) =>
    setOthers((prev) => {
      const n = new Set(prev);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });

  const nothing = weeksAhead === 0 && others.size === 0;

  return (
    <div className="bd-overlay" onMouseDown={onClose}>
      <div className="bd-dialog bd-copy" onMouseDown={(e) => e.stopPropagation()} role="dialog" aria-modal="true">
        <div className="bd-dlg-head">
          <Copy size={20} className="bd-dlg-icon" />
          <div className="bd-dlg-title">
            {t("wt.copyTitle")} · {group.name}
          </div>
          <button className="bd-icon-btn" onClick={onClose} aria-label={t("board.close")}>
            <X size={16} />
          </button>
        </div>

        <div className="bd-copy-grid">
          <label>
            <span>{t("wt.weeksAhead")}</span>
            <input type="number" min={0} max={26} value={weeksAhead} onChange={(e) => setWeeksAhead(Math.max(0, Math.min(26, Number(e.target.value) || 0)))} />
          </label>
          <label>
            <span>{t("wt.scale")}</span>
            <input type="number" min={10} max={300} step={5} value={scale} onChange={(e) => setScale(Number(e.target.value) || 100)} />
          </label>
          <div className="wide">
            <span className="bd-copy-label">{t("wt.otherGroups")}</span>
            <div className="bd-copy-groups">
              {groups
                .filter((g) => g.id !== group.id)
                .map((g) => (
                  <label key={g.id} className="bd-check">
                    <input type="checkbox" checked={others.has(g.id)} onChange={() => toggle(g.id)} /> {g.name}
                  </label>
                ))}
            </div>
          </div>
          <label className="bd-check wide">
            <input type="checkbox" checked={overwrite} onChange={(e) => setOverwrite(e.target.checked)} /> {t("wt.overwrite")}
          </label>
        </div>
        <p className="bd-pub-line bd-pub-note">{t("wt.matchNote")}</p>
        {result && (
          <p className="bd-pub-line">
            {t("wt.result").replace("{w}", String(result.written)).replace("{s}", String(result.skippedExisting)).replace("{u}", String(result.unmatched))}
          </p>
        )}
        {error && <div className="bd-banner bd-banner-bad">{t("pub.failed")}</div>}
        <div className="bd-dlg-actions">
          <button
            className="bd-btn bd-btn-primary"
            disabled={busy || nothing}
            onClick={() => run(() => copyWeek({ groupId: group.id, weekStart: week, weeksAhead, otherGroupIds: [...others], scalePercent: scale, overwrite }), true)}
          >
            {t("wt.copy")}
          </button>
        </div>

        <div className="bd-copy-sep" />
        <b className="bd-copy-label">{t("wt.templates")}</b>
        <div className="bd-copy-save">
          <input className="bd-text" value={name} placeholder={t("wt.templateName")} onChange={(e) => setName(e.target.value)} />
          <button
            className="bd-btn"
            disabled={busy || !name.trim()}
            onClick={() =>
              run(async () => {
                await saveTemplate(name.trim(), group.id, week);
                setName("");
                await loadTemplates();
              })
            }
          >
            {t("wt.saveTemplate")}
          </button>
        </div>
        {templates.length === 0 && <p className="bd-pub-line bd-pub-note">{t("wt.noTemplates")}</p>}
        {templates.map((tpl) => (
          <div key={tpl.id} className="bd-adapt-row">
            <span className="bd-adapt-name">{tpl.name}</span>
            <span className="bd-adapt-what">
              {tpl.items.length} {t("pub.sessions")}
            </span>
            <button
              className="bd-link"
              disabled={busy}
              onClick={() =>
                run(async () => {
                  const r = await applyTemplate(tpl.id, group.id, week, overwrite);
                  setResult(r);
                  onDone();
                })
              }
            >
              {t("wt.applyHere")}
            </button>
            <button
              className="bd-icon-btn bd-icon-sm"
              disabled={busy}
              onClick={() =>
                run(async () => {
                  await deleteTemplate(tpl.id);
                  await loadTemplates();
                })
              }
              aria-label={t("common.delete")}
            >
              <X size={12} />
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}

const shortRange = (start: Date) => {
  const end = addDays(start, 6);
  return `${start.getDate()}.${start.getMonth() + 1} – ${end.getDate()}.${end.getMonth() + 1}`;
};

/**
 * "Copy from last week": the week before into the week on the board, for the group in view, the athlete in view
 * (their personal sessions) or every group. Shows what will happen first (a dry run), then copies.
 */
export function CopyPreviousDialog({
  owner,
  weekStart,
  onClose,
  onDone,
}: {
  owner: { groupId?: string; athleteId?: string; name: string };
  weekStart: Date;
  onClose: () => void;
  onDone: (r: CopyResult) => void;
}) {
  const { t } = useLang();
  const week = toDateInput(weekStart);
  const [overwrite, setOverwrite] = useState(false);
  // the workouts themselves, or only which sessions there are, when, and their sport
  const [mode, setMode] = useState<"workouts" | "structure">("workouts");
  const structure = mode === "structure";
  const [preview, setPreview] = useState<CopyResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const req = { groupId: owner.groupId, athleteId: owner.athleteId, weekStart: week, overwrite: !structure && overwrite, mode };

  useEffect(() => {
    let live = true;
    setPreview(null);
    setError(false);
    copyPreviousWeek({ ...req, dryRun: true })
      .then((r) => live && setPreview(r))
      .catch(() => live && setError(true));
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [owner.groupId, owner.athleteId, week, overwrite, mode]);

  const run = async () => {
    setBusy(true);
    setError(false);
    try {
      onDone(await copyPreviousWeek(req));
    } catch {
      setError(true);
      setBusy(false);
    }
  };

  const n = (k: string, v: number) => t(k).replace("{n}", String(v));
  const nothingThere = preview && !preview.source;
  const nothingToDo = preview && !preview.written && !preview.created;

  return (
    <div className="bd-overlay" onMouseDown={onClose}>
      <div className="bd-dialog bd-copy" onMouseDown={(e) => e.stopPropagation()} role="dialog" aria-modal="true">
        <div className="bd-dlg-head">
          <History size={20} className="bd-dlg-icon" />
          <div className="bd-dlg-title">
            {t("wp.title")} · {owner.name}
          </div>
          <button className="bd-icon-btn" onClick={onClose} aria-label={t("board.close")}>
            <X size={16} />
          </button>
        </div>
        <p className="bd-pub-line">
          {t("wp.from")} <bdi dir="ltr">{shortRange(addDays(weekStart, -7))}</bdi> {t("wp.to")} (<bdi dir="ltr">{shortRange(weekStart)}</bdi>)
        </p>

        <div className="bd-wp-modes" role="radiogroup" aria-label={t("wp.modeLabel")}>
          {(["workouts", "structure"] as const).map((m) => (
            <button key={m} type="button" role="radio" aria-checked={mode === m} className={mode === m ? "on" : ""} onClick={() => setMode(m)}>
              <b>{t(`wp.mode.${m}`)}</b>
              <small>{t(`wp.mode.${m}.hint`)}</small>
            </button>
          ))}
        </div>

        {!preview && !error && <p className="bd-pub-line bd-pub-note">{t("wp.checking")}</p>}
        {nothingThere && <div className="bd-banner bd-banner-info">{t(structure && preview?.regular ? "wp.emptyStructure" : "wp.empty")}</div>}
        {preview && !nothingThere && (
          <ul className="bd-wp-list">
            {!!preview.written && <li>{n("wp.written", preview.written)}</li>}
            {!!preview.created && <li>{n(structure ? "wp.createdEmpty" : "wp.created", preview.created)}</li>}
            {!!preview.already && <li className="bd-muted">{n("wp.already", preview.already)}</li>}
            {!!preview.regular && <li className="bd-muted">{n("wp.regular", preview.regular)}</li>}
            {!!preview.skippedExisting && <li className="bd-muted">{n("wp.skipped", preview.skippedExisting)}</li>}
            {!!preview.unmatched && <li className="bd-muted">{n("wp.unmatched", preview.unmatched)}</li>}
          </ul>
        )}
        {!structure && (
          <label className="bd-check">
            <input type="checkbox" checked={overwrite} onChange={(e) => setOverwrite(e.target.checked)} /> {t("wp.overwrite")}
          </label>
        )}
        <p className="bd-pub-line bd-pub-note">{t(structure ? "wp.whatStructure" : "wp.what")}</p>
        {error && <div className="bd-banner bd-banner-bad">{t("pub.failed")}</div>}
        <div className="bd-dlg-actions">
          <button className="bd-btn" onClick={onClose}>
            {t("board.close")}
          </button>
          <button className="bd-btn bd-btn-primary" disabled={busy || !preview || !!nothingToDo} onClick={run}>
            {t("wp.copy")}
          </button>
        </div>
      </div>
    </div>
  );
}
