import { useState } from "react";
import { Star } from "lucide-react";
import type { SessionOccurrence } from "@/shared/types";
import { removeWorkoutFeedback, saveWorkoutFeedback } from "@/api/library";
import { useLang } from "@/i18n/LanguageContext";

const TAGS = ["flow", "difficulty", "engagement"] as const;

/** The coach rates the workout a session used (1-5 stars, tags, a short note): it feeds the library's "successful" list. */
export default function WorkoutFeedback({ occ, onChanged }: { occ: SessionOccurrence; onChanged: () => void }) {
  const { t } = useLang();
  const fb = occ.coachFeedback;
  const [rating, setRating] = useState(fb?.rating ?? 0);
  const [tags, setTags] = useState<Set<string>>(new Set(fb?.tags ?? []));
  const [note, setNote] = useState(fb?.note ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);

  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setError(false);
    try {
      await fn();
      onChanged();
    } catch {
      setError(true);
      setBusy(false);
    }
  };

  return (
    <div className="bd-adapt">
      <div className="bd-adapt-head">
        <b>{t("wf.title")}</b>
        {fb && (
          <button className="bd-link bd-link-danger" disabled={busy} onClick={() => run(() => removeWorkoutFeedback(occ.id))}>
            {t("common.delete")}
          </button>
        )}
      </div>
      <div className="wf-stars" role="group" aria-label={t("wf.rating")}>
        {[1, 2, 3, 4, 5].map((n) => (
          <button key={n} className={n <= rating ? "on" : ""} onClick={() => setRating(n)} aria-label={`${n}`}>
            <Star size={20} fill={n <= rating ? "currentColor" : "none"} />
          </button>
        ))}
      </div>
      <div className="wf-tags">
        {TAGS.map((tag) => (
          <button
            key={tag}
            className={tags.has(tag) ? "on" : ""}
            onClick={() =>
              setTags((prev) => {
                const n = new Set(prev);
                if (n.has(tag)) n.delete(tag);
                else n.add(tag);
                return n;
              })
            }
          >
            {t(`wf.tag.${tag}`)}
          </button>
        ))}
      </div>
      <input className="bd-text" value={note} placeholder={t("wf.note")} onChange={(e) => setNote(e.target.value)} />
      <button className="bd-btn bd-btn-primary" disabled={busy || !rating} onClick={() => run(() => saveWorkoutFeedback(occ.id, rating, [...tags], note))}>
        {fb ? t("aw.update") : t("common.save")}
      </button>
      {error && <div className="bd-error">{t("board.error")}</div>}
    </div>
  );
}
