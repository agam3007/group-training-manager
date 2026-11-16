import { useState } from "react";
import { Flag, Trash2, X } from "lucide-react";
import type { GoalEvent, GoalKind, GoalPriority, Group } from "@/shared/types";
import { createGoal, deleteGoal, updateGoal } from "@/api/goals";
import type { GoalInput } from "@/api/goals";
import { useLang } from "@/i18n/LanguageContext";
import { GoalAthletesDialog } from "./GoalAthletesDialog";
// uses the board's dialog styles (bd-*), loaded globally with the app

interface GoalDialogProps {
  /** owner choices; omit both when `fixedOwner` is given */
  groups?: Group[];
  athletes?: { id: string; name: string }[];
  /** the owner is known (athlete profile / group page): no owner picker */
  fixedOwner?: { type: "group" | "athlete"; id: string };
  /** set = edit (with delete) */
  goal?: GoalEvent;
  defaultDate: string; // YYYY-MM-DD
  /** "g:<id>" | "a:<id>" | "" */
  defaultOwner?: string;
  onClose: () => void;
  onSaved: () => void;
}

const KINDS: GoalKind[] = ["race", "test", "camp", "goal"];
const PRIORITIES: GoalPriority[] = ["A", "B", "C"];
const GOAL_SPORTS = ["", "triathlon", "swim", "bike", "run"] as const;

/** Create / edit a race, test, camp or goal of a group or an athlete (doc 18 §6). */
export function GoalDialog({ groups = [], athletes = [], fixedOwner, goal, defaultDate, defaultOwner, onClose, onSaved }: GoalDialogProps) {
  const { t } = useLang();
  const [kind, setKind] = useState<GoalKind>(goal?.kind ?? "race");
  const [priority, setPriority] = useState<GoalPriority>(goal?.priority ?? "B");
  const [title, setTitle] = useState(goal?.title ?? "");
  const [date, setDate] = useState(goal?.date ?? defaultDate);
  const [endDate, setEndDate] = useState(goal?.endDate ?? "");
  const [owner, setOwner] = useState(
    fixedOwner
      ? `${fixedOwner.type === "group" ? "g" : "a"}:${fixedOwner.id}`
      : goal
        ? `${goal.ownerType === "group" ? "g" : "a"}:${goal.ownerId}`
        : defaultOwner || (groups[0] ? `g:${groups[0].id}` : "")
  );
  const [sport, setSport] = useState<string>(goal?.sport ?? "");
  const [location, setLocation] = useState(goal?.location ?? "");
  const [distance, setDistance] = useState(goal?.distance ?? "");
  const [target, setTarget] = useState(goal?.target ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const [planning, setPlanning] = useState(false);

  const save = async () => {
    if (!title.trim() || !date || !owner || (endDate && endDate < date)) {
      setError(true);
      return;
    }
    setBusy(true);
    setError(false);
    const body: GoalInput = {
      kind,
      priority: kind === "race" ? priority : undefined,
      title: title.trim(),
      date,
      endDate: endDate && endDate !== date ? endDate : undefined,
      sport: (sport || undefined) as GoalEvent["sport"],
      location: location.trim() || undefined,
      distance: distance.trim() || undefined,
      target: target.trim() || undefined,
      ownerType: owner.startsWith("g:") ? "group" : "athlete",
      ownerId: owner.slice(2),
      plan: goal?.plan,
      review: goal?.review,
      done: goal?.done,
    };
    try {
      if (goal) await updateGoal(goal.id, body);
      else await createGoal(body);
      onSaved();
    } catch {
      setError(true);
      setBusy(false);
    }
  };

  const remove = async () => {
    if (!goal) return;
    setBusy(true);
    try {
      await deleteGoal(goal.id);
      onSaved();
    } catch {
      setError(true);
      setBusy(false);
    }
  };

  // one popup at a time: planning per athlete replaces this dialog
  if (planning && goal) return <GoalAthletesDialog goal={goal} onClose={() => setPlanning(false)} />;

  return (
    <div className="bd-overlay" onMouseDown={onClose}>
      <div className="bd-dialog" onMouseDown={(e) => e.stopPropagation()} role="dialog" aria-modal="true">
        <div className="bd-dlg-head">
          <Flag size={20} className="bd-dlg-icon" />
          <div className="bd-dlg-title">{goal ? t("goal.editTitle") : t("goal.newTitle")}</div>
          <button className="bd-icon-btn" onClick={onClose} aria-label={t("board.close")}>
            <X size={16} />
          </button>
        </div>

        <div className="bd-adapt-modes">
          {KINDS.map((k) => (
            <label key={k} className={kind === k ? "sel" : ""}>
              <input type="radio" checked={kind === k} onChange={() => setKind(k)} />
              {t(`goal.kind.${k}`)}
            </label>
          ))}
        </div>
        {kind === "race" && (
          <div className="bd-adapt-modes">
            {PRIORITIES.map((p) => (
              <label key={p} className={priority === p ? "sel" : ""}>
                <input type="radio" checked={priority === p} onChange={() => setPriority(p)} />
                {t(`goal.priority.${p}`)}
              </label>
            ))}
          </div>
        )}

        <input className="bd-text" placeholder={t("goal.titlePlaceholder")} value={title} onChange={(e) => setTitle(e.target.value)} autoFocus />
        <div className="bd-fields bd-fields-row">
          <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          {(kind === "camp" || endDate) && (
            <>
              <span>–</span>
              <input type="date" value={endDate} min={date} onChange={(e) => setEndDate(e.target.value)} />
            </>
          )}
        </div>

        {!fixedOwner && (
        <label className="bd-field">
          <span>{t("goal.owner")}</span>
          <select value={owner} onChange={(e) => setOwner(e.target.value)}>
            <optgroup label={t("board.group")}>
              {groups.map((g) => (
                <option key={g.id} value={`g:${g.id}`}>
                  {g.name}
                </option>
              ))}
            </optgroup>
            <optgroup label={t("board.forAthlete")}>
              {athletes.map((a) => (
                <option key={a.id} value={`a:${a.id}`}>
                  {a.name}
                </option>
              ))}
            </optgroup>
          </select>
        </label>
        )}
        <label className="bd-field">
          <span>{t("goal.sport")}</span>
          <select value={sport} onChange={(e) => setSport(e.target.value)}>
            {GOAL_SPORTS.map((sp) => (
              <option key={sp} value={sp}>
                {sp ? t(`group.sport.${sp === "triathlon" ? "triathlon" : sp}`) : "—"}
              </option>
            ))}
          </select>
        </label>
        <input className="bd-text" placeholder={t("goal.location")} value={location} onChange={(e) => setLocation(e.target.value)} />
        <input className="bd-text" placeholder={t("goal.distance")} value={distance} onChange={(e) => setDistance(e.target.value)} />
        <input className="bd-text" placeholder={t("goal.target")} value={target} onChange={(e) => setTarget(e.target.value)} />

        {error && <div className="bd-error">{t("board.error")}</div>}
        <div className="bd-dlg-actions">
          <button className="bd-btn bd-btn-primary" disabled={busy} onClick={save}>
            {goal ? t("common.save") : t("board.create")}
          </button>
          {goal && (
            <button className="bd-btn" disabled={busy} onClick={() => setPlanning(true)}>
              {t("goal.planFor")}
            </button>
          )}
          {goal && (
            <button className="bd-btn bd-btn-danger" disabled={busy} onClick={remove}>
              <Trash2 size={15} /> {t("common.delete")}
            </button>
          )}
          <button className="bd-btn" onClick={onClose}>
            {t("board.close")}
          </button>
        </div>
      </div>
    </div>
  );
}
