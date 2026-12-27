import { useState } from "react";
import { Ban, CheckCircle2, CircleDashed, MessageSquarePlus, MessageSquareText, Pencil, PencilLine, Redo2, Star, X } from "lucide-react";
import type { ExecutionStatus, SessionOccurrence, Training, TrainingSnapshot, TrainingType } from "@/shared/types";
import { moveSession, removeSessionFeedback, saveSessionFeedback, updateExtraSession } from "@/api/sessions";
import { useLang } from "@/i18n/LanguageContext";
import { addDays, canFeedback, fromInputs, toDateInput, toTimeInput, whenText } from "./boardUtils";
import PlannedVsDone from "./PlannedVsDone";

const STATUSES: ExecutionStatus[] = ["done", "partial", "modified", "not_done"];
const STATUS_ICON = { done: CheckCircle2, partial: CircleDashed, modified: PencilLine, not_done: Ban };
const TAGS = ["flow", "difficulty", "engagement"] as const;
const RPE = Array.from({ length: 10 }, (_, i) => i + 1);

/** the athlete the board is filtered to */
export type FeedbackAthlete = { id: string; name: string };

/** the board's full workout editor; "performed" = writing what was done in a past session */
export type OpenEditor = (training: Training, save: (tr: Training) => Promise<void>, as?: "performed") => void;

/** Who the feedback is about and what is already written: one athlete (personal session / athlete filter) or the whole session. */
function currentFeedback(occ: SessionOccurrence, athlete?: FeedbackAthlete) {
  const who = occ.personal && occ.athleteId ? { id: occ.athleteId, name: occ.athleteName ?? "" } : athlete;
  // the rating is of the session's workout: not asked about one athlete of a group session
  const rates = !who || !!occ.personal;
  const own = who ? occ.athleteFeedback?.find((f) => f.athleteId === who.id) : occ.report;
  const rated = rates ? occ.coachFeedback : undefined;
  const fb = { status: own?.status, rpe: own?.rpe, rating: rated?.rating, tags: rated?.tags ?? [], note: own?.note ?? rated?.note, performed: own?.performed };
  // the workout the feedback is about: one athlete's own workout or level's when the board shows them, else the session's
  const planned = who && !occ.personal ? ((occ.myPlan?.mode === "replaced" && occ.myPlan.training) || occ.myVariant?.training || occ.plannedTraining) : occ.plannedTraining;
  return { who, rates, fb, planned, given: !!(fb.status || fb.rpe || fb.rating || fb.note) };
}

/** The editor starts from what was planned (a copy: the plan itself is not touched), or from what was already written. */
function doneDraft(occ: SessionOccurrence, planned?: TrainingSnapshot, performed?: TrainingSnapshot): Training {
  const from = performed ?? planned;
  const type = (from?.type ?? occ.sports?.[0] ?? "swim") as TrainingType;
  return {
    description: "",
    notes: "",
    equipment: [],
    ...from,
    id: performed?.id ?? crypto.randomUUID(),
    title: from?.title ?? "",
    type,
    steps: (from?.steps ?? []).map((s) => ({ ...s })),
    creationDate: new Date(),
  } as Training;
}

/**
 * The color a past session's block takes from its feedback: green = done in full, orange = partly or with changes,
 * red = not done. Nothing before the session is over or before a status is given.
 */
export function feedbackTone(occ: SessionOccurrence, athlete?: FeedbackAthlete): "" | "st-done" | "st-partial" | "st-not_done" {
  if (!canFeedback(occ)) return "";
  const status = currentFeedback(occ, athlete).fb.status;
  if (!status) return "";
  return status === "done" ? "st-done" : status === "not_done" ? "st-not_done" : "st-partial";
}

/** On a past session's block: "Feedback" to write one, or a short summary of the one written. A click opens the form. */
export function FeedbackChip({ occ, athlete, onOpen }: { occ: SessionOccurrence; athlete?: FeedbackAthlete; onOpen: (occ: SessionOccurrence) => void }) {
  const { t } = useLang();
  if (!canFeedback(occ)) return null;
  const { fb, given } = currentFeedback(occ, athlete);
  const Icon = fb.status ? STATUS_ICON[fb.status] : given ? MessageSquareText : MessageSquarePlus;
  const title = given
    ? [fb.status && t(`fb.status.${fb.status}`), fb.rpe && `RPE ${fb.rpe}`, fb.rating && `${fb.rating}/5`, fb.note].filter(Boolean).join(" · ")
    : t("fb.write");
  const open = (e: React.SyntheticEvent) => {
    e.stopPropagation();
    e.preventDefault();
    onOpen(occ);
  };
  return (
    <span
      role="button"
      tabIndex={0}
      className={`fb-chip${given ? ` given fb-${fb.status ?? "none"}` : ""}${fb.rpe ? " has-rpe" : ""}`}
      title={title}
      aria-label={title}
      onClick={open}
      onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && open(e)}
    >
      <Icon size={fb.status ? 14 : 12} />
      {!given && <span>{t("fb.chip")}</span>}
      {fb.status && <span className="fb-chip-status">{t(`fb.status.${fb.status}`)}</span>}
      {fb.rpe && <span dir="ltr">RPE {fb.rpe}</span>}
      {fb.rating && (
        <span dir="ltr" className="fb-chip-star">
          {fb.rating}★
        </span>
      )}
    </span>
  );
}

/** The form: how much was done, how hard it was, how the workout worked, and a note. Any one of them is enough to save. */
export function FeedbackForm({
  occ,
  athlete,
  onSaved,
  onDirty,
  onOpenEditor,
}: {
  occ: SessionOccurrence;
  athlete?: FeedbackAthlete;
  /** `stay`: saved from the editor of what was done; the form stays open to show it next to the plan */
  onSaved: (stay?: boolean) => void;
  onDirty?: () => void;
  /** "with changes" opens the editor to write what was done; without it the status is only marked */
  onOpenEditor?: OpenEditor;
}) {
  const { t } = useLang();
  const { who, rates, fb, planned, given } = currentFeedback(occ, athlete);
  const [status, setStatus] = useState(fb.status);
  const [performed, setPerformed] = useState<TrainingSnapshot | undefined>(fb.performed);
  const [rpe, setRpe] = useState(fb.rpe);
  const [rating, setRating] = useState(fb.rating);
  const [tags, setTags] = useState<string[]>(fb.tags);
  const [note, setNote] = useState(fb.note ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const [saved, setSaved] = useState(false);

  const edit = <T,>(set: (v: T) => void) => (v: T) => {
    set(v);
    setSaved(false);
    onDirty?.();
  };
  const filled = !!(status || rpe || rating || note.trim());

  // not done: the session can be postponed to a later day instead (the whole session, so not from one athlete's feedback)
  const startAt = new Date(occ.startTime);
  const length = new Date(occ.endTime).getTime() - startAt.getTime();
  const canPostpone = status === "not_done" && (!who || !!occ.personal) && !occ.source && occ.status !== "cancelled";
  const [ppDate, setPpDate] = useState(() => {
    const next = addDays(startAt, 1);
    return toDateInput(next > new Date() ? next : new Date());
  });
  const [ppTime, setPpTime] = useState(toTimeInput(startAt));
  // a session with no exact hour keeps its part of the day (its nominal hour)
  const ppStart = fromInputs(ppDate, occ.timeOfDay ? toTimeInput(startAt) : ppTime);
  const ppOk = !isNaN(ppStart.getTime()) && ppStart > startAt;

  const run = async (fn: () => Promise<unknown>, after?: () => void, stay?: boolean) => {
    setBusy(true);
    setError(false);
    try {
      await fn();
      after?.();
      onSaved(stay);
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  };
  const body = (over: { status?: ExecutionStatus; performed?: TrainingSnapshot } = {}) => {
    const st = "status" in over ? over.status : status;
    const done = "performed" in over ? over.performed : performed;
    return {
      athleteId: who?.id,
      status: st,
      rpe,
      rating: rates ? rating : undefined,
      tags: rates && rating ? tags : undefined,
      note: note.trim() || undefined,
      performed: st === "modified" ? done : undefined,
    };
  };
  const save = () =>
    run(
      () => saveSessionFeedback(occ.id, body()),
      () => setSaved(true)
    );
  /** the editor of what was done: saving it saves the feedback at once (with what else is in the form) */
  const writeDone = () =>
    onOpenEditor?.(
      doneDraft(occ, planned, performed),
      async (tr) => {
        const done = tr as TrainingSnapshot;
        setStatus("modified");
        setPerformed(done);
        await run(() => saveSessionFeedback(occ.id, body({ status: "modified", performed: done })), () => setSaved(true), true);
      },
      "performed"
    );
  const pickStatus = (s: ExecutionStatus) => {
    const next = status === s ? undefined : s;
    edit(setStatus)(next);
    // "with changes": straight to writing what was done, unless it is already written
    if (next === "modified" && !performed && onOpenEditor) writeDone();
  };
  /** move the session to the chosen day; what was written about its missed time no longer applies */
  const postpone = () =>
    run(async () => {
      const end = new Date(ppStart.getTime() + length);
      if (occ.status === "extra") await updateExtraSession(occ.id, ppStart, end);
      else await moveSession(occ.id, ppStart, end);
      if (given) await removeSessionFeedback(occ.id, who?.id);
    });
  const remove = () =>
    run(
      () => removeSessionFeedback(occ.id, who?.id),
      () => {
        setStatus(undefined);
        setRpe(undefined);
        setRating(undefined);
        setTags([]);
        setNote("");
        setPerformed(undefined);
        setSaved(false);
      }
    );

  // the athletes' own reports, next to the coach's feedback on the whole group
  const reports = who ? [] : (occ.athleteFeedback ?? []);

  return (
    <div className="fb-form">
      <div className="fb-q">
        <b>{t("fb.howMuch")}</b>
        <div className="fb-status" role="group" aria-label={t("fb.howMuch")}>
          {STATUSES.map((s) => {
            const Icon = STATUS_ICON[s];
            return (
              <button key={s} type="button" className={`fb-${s}${status === s ? " on" : ""}`} aria-pressed={status === s} onClick={() => pickStatus(s)}>
                <Icon size={15} /> {t(`fb.status.${s}`)}
              </button>
            );
          })}
        </div>
      </div>

      {status === "modified" && (
        <div className="fb-done">
          {performed ? (
            <>
              <PlannedVsDone planned={planned} done={performed} />
              {onOpenEditor && (
                <div className="fb-done-actions">
                  <button type="button" className="bd-btn" disabled={busy} onClick={writeDone}>
                    <Pencil size={13} /> {t("fb.editDone")}
                  </button>
                  <button type="button" className="bd-link bd-link-danger" disabled={busy} onClick={() => edit(setPerformed)(undefined)}>
                    {t("fb.removeDone")}
                  </button>
                </div>
              )}
            </>
          ) : (
            onOpenEditor && (
              <div className="fb-done-ask">
                <span>{t("fb.doneAsk")}</span>
                <button type="button" className="bd-btn" disabled={busy} onClick={writeDone}>
                  <PencilLine size={14} /> {t("fb.writeDone")}
                </button>
              </div>
            )
          )}
        </div>
      )}

      {canPostpone && (
        <div className="fb-pp">
          <b>{t("pp.ask")}</b>
          <div className="fb-pp-row">
            <input type="date" className="bd-text" value={ppDate} min={toDateInput(startAt)} onChange={(e) => setPpDate(e.target.value)} aria-label={t("pp.date")} />
            {!occ.timeOfDay && <input type="time" className="bd-text" value={ppTime} onChange={(e) => setPpTime(e.target.value)} aria-label={t("pp.time")} />}
            <button type="button" className="bd-btn" disabled={busy || !ppOk} onClick={postpone}>
              <Redo2 size={14} /> {t("pp.move")}
            </button>
          </div>
        </div>
      )}

      <div className="fb-q">
        <b>{who ? t("fb.rpe") : t("fb.rpeGroup")}</b>
        <div className="fb-rpe" role="group" aria-label="RPE" dir="ltr">
          {RPE.map((n) => (
            <button key={n} type="button" className={`${n <= 3 ? "lo" : n <= 6 ? "mid" : n <= 8 ? "hi" : "max"}${rpe === n ? " on" : ""}`} aria-pressed={rpe === n} onClick={() => edit(setRpe)(rpe === n ? undefined : n)}>
              {n}
            </button>
          ))}
        </div>
        <div className="fb-scale" dir="ltr">
          <span>{t("fb.easy")}</span>
          <span>{t("fb.maximal")}</span>
        </div>
      </div>

      {rates && (
        <div className="fb-q">
          <b>{t("wf.title")}</b>
          <div className="fb-rate">
            <div className="wf-stars" role="group" aria-label={t("wf.rating")}>
              {[1, 2, 3, 4, 5].map((n) => (
                <button key={n} type="button" className={rating && n <= rating ? "on" : ""} onClick={() => edit(setRating)(rating === n ? undefined : n)} aria-label={`${n}`}>
                  <Star size={22} fill={rating && n <= rating ? "currentColor" : "none"} />
                </button>
              ))}
            </div>
            {!!rating && (
              <div className="wf-tags">
                {TAGS.map((tag) => (
                  <button key={tag} type="button" className={tags.includes(tag) ? "on" : ""} aria-pressed={tags.includes(tag)} onClick={() => edit(setTags)(tags.includes(tag) ? tags.filter((x) => x !== tag) : [...tags, tag])}>
                    {t(`wf.tag.${tag}`)}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      <label className="fb-q">
        <b>{t("fb.note")}</b>
        <textarea className="bd-text" rows={3} maxLength={1000} value={note} placeholder={t("fb.notePlaceholder")} onChange={(e) => edit(setNote)(e.target.value)} />
      </label>
      {who && <div className="fb-hint">{t("fb.athleteHint")}</div>}

      {reports.length > 0 && (
        <div className="bd-adapt">
          <div className="bd-adapt-head">
            <b>{t("board.athleteFeedback")}</b>
          </div>
          {reports.map((f) => (
            <div key={f.athleteId} className="bd-adapt-row">
              <span className="bd-adapt-name">{f.athleteName}</span>
              <span className="bd-adapt-what">{[f.status && t(`fb.status.${f.status}`), f.rpe && `RPE ${f.rpe}`, f.note].filter(Boolean).join(" · ")}</span>
            </div>
          ))}
        </div>
      )}

      {error && <div className="bd-error">{t("board.error")}</div>}
      <div className="fb-actions">
        <button type="button" className="bd-btn bd-btn-primary" disabled={busy || !filled} onClick={save}>
          {given ? t("aw.update") : t("common.save")}
        </button>
        {given && (
          <button type="button" className="bd-link bd-link-danger" disabled={busy} onClick={remove}>
            {t("fb.remove")}
          </button>
        )}
        {saved && <span className="fb-saved">{t("fb.saved")}</span>}
      </div>
    </div>
  );
}

/** The form on its own, opened from a session's block without opening the session. */
export function FeedbackDialog({
  occ,
  athlete,
  onClose,
  onSaved,
  onOpenEditor,
}: {
  occ: SessionOccurrence;
  athlete?: FeedbackAthlete;
  onClose: () => void;
  onSaved: (stay?: boolean) => void;
  onOpenEditor?: OpenEditor;
}) {
  const { t } = useLang();
  const [dirty, setDirty] = useState(false); // a click outside must not throw away what was written
  const start = new Date(occ.startTime);
  const who = occ.personal ? occ.athleteName : athlete?.name;
  return (
    <div className="bd-overlay" onMouseDown={() => !dirty && onClose()}>
      <div className="bd-dialog fb-dialog" onMouseDown={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-label={t("fb.title")}>
        <div className="bd-dlg-head">
          <MessageSquareText size={20} className="bd-dlg-icon" />
          <div className="bd-dlg-title">
            {t("fb.title")}
            {who ? ` · ${who}` : ""}
            <small>
              {[occ.personal ? "" : occ.groupName, occ.title || occ.plannedTraining?.title].filter(Boolean).join(" · ")}{" "}
              <span>
                {t(`day.full.${start.getDay()}`)}{" "}
                <bdi dir="ltr">
                  {start.getDate()}.{start.getMonth() + 1}
                </bdi>{" "}
                · <bdi dir={occ.timeOfDay ? undefined : "ltr"}>{whenText(occ, t)}</bdi>
              </span>
            </small>
          </div>
          <button className="bd-icon-btn" onClick={onClose} aria-label={t("board.close")}>
            <X size={16} />
          </button>
        </div>
        <FeedbackForm occ={occ} athlete={athlete} onSaved={onSaved} onDirty={() => setDirty(true)} onOpenEditor={onOpenEditor} />
      </div>
    </div>
  );
}
