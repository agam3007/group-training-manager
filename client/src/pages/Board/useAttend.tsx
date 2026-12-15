import { X } from "lucide-react";
import type { Group, SessionOccurrence, SessionSplit } from "@/shared/types";
import { saveSessionSplit } from "@/api/sessions";
import { updateGroup } from "@/api/group";
import { useLang } from "@/i18n/LanguageContext";
import AttendDaysPicker from "@/components/groups/AttendDays/AttendDaysPicker";
import { comesTo, dayShort, daysOf, groupDays, slotDay, withDays } from "@/components/groups/AttendDays/attendDays";

/**
 * Who comes to this session, for athletes who come only on some days: their days (kept on the group), and one-time
 * changes in this session (comes today although it is not their day, or not today although it is). "Comes today" for an
 * athlete with one day also takes them off that day's session of the same week: a one-time change of day.
 */

export interface AttendCtx {
  occ: SessionOccurrence;
  group: Group;
  split: SessionSplit | undefined;
  /** the board's sessions of the week */
  weekSessions?: SessionOccurrence[];
  run: (job: () => Promise<void>) => void;
  setSplit: (s: SessionSplit) => void;
  onGroupChanged: () => void;
}

const fmt = (iso: string) => {
  const d = new Date(iso);
  return `${d.getDate()}.${d.getMonth() + 1}`;
};

export function useAttend({ occ, group, split, weekSessions, run, setSplit, onGroupChanged }: AttendCtx) {
  const { t } = useLang();
  const days = groupDays(group);
  // the group's other sessions this week (a one-time move goes to one of them)
  const others = (weekSessions ?? []).filter((s) => s.groupId === occ.groupId && s.id !== occ.id && s.status !== "cancelled" && !s.personal).sort((a, b) => a.startTime.localeCompare(b.startTime));
  const once = (id: string) => split?.attend?.[id];
  const here = (id: string) => comesTo(group, split, id, occ);
  /** the other session of the week where the athlete's one-time change pairs with this one */
  const pairOf = (id: string) => {
    const v = once(id);
    return v === undefined ? undefined : others.find((s) => s.split?.attend?.[id] === !v);
  };

  const saveHere = async (patch: Record<string, boolean | null>) => setSplit(await saveSessionSplit(occ.id, { attend: patch }));
  const saveThere = (s: SessionOccurrence, patch: Record<string, boolean | null>) => saveSessionSplit(s.id, { attend: patch });

  /** comes today although it is not their day; with one day, that day's session this week loses them */
  const comeToday = (id: string) =>
    // kept away today by a one-time change: undoing it is enough
    once(id) === false ? undo(id) : run(async () => {
      const own = daysOf(group, id);
      const from = own?.length === 1 ? others.find((s) => slotDay(s) === own[0] && comesTo(group, s.split, id, s)) : undefined;
      if (from) await saveThere(from, { [id]: false });
      await saveHere({ [id]: true });
    });
  /** not today although it is their day */
  const skipToday = (id: string) => run(() => saveHere({ [id]: false }));
  /** not today, to another session of this week instead */
  const moveTo = (id: string, to: SessionOccurrence) =>
    run(async () => {
      await saveThere(to, { [id]: true });
      await saveHere({ [id]: false });
    });
  /** back to the athlete's days, here and in the session it was paired with */
  const undo = (id: string) =>
    run(async () => {
      const pair = pairOf(id);
      if (pair) await saveThere(pair, { [id]: null });
      await saveHere({ [id]: null });
    });
  /** their days, from now on */
  const setDays = (id: string, d: number[] | undefined) =>
    run(async () => {
      const saved = await updateGroup(group.id, { attendDays: withDays(group, id, d) });
      if (!saved?.id) throw new Error("save failed");
      onGroupChanged();
    });

  /** the one-time tag of an athlete in this session, with its undo */
  const tag = (id: string) => {
    const v = once(id);
    if (v === undefined) return null;
    const pair = pairOf(id);
    const text = v
      ? pair
        ? t("ad.insteadOf").replace("{d}", `${dayShort(slotDay(pair), t)} ${fmt(pair.startTime)}`)
        : t("ad.todayOnly")
      : pair
        ? t("ad.movedTo").replace("{d}", `${dayShort(slotDay(pair), t)} ${fmt(pair.startTime)}`)
        : t("ad.notToday");
    return (
      <span className={`lv-tag ${v ? "today" : "away"}`}>
        {text}
        <button className="at-undo" onClick={() => undo(id)} title={t("lv.undo")} aria-label={t("lv.undo")}>
          <X size={10} />
        </button>
      </span>
    );
  };

  /** the athlete's days button; in this session it also holds the one-time changes */
  const daysButton = (id: string) => {
    const comes = here(id);
    return (
      <AttendDaysPicker
        days={daysOf(group, id)}
        groupDays={days}
        quiet
        onChange={(d) => setDays(id, d)}
        extra={
          <>
            <b>{t("ad.onceTitle").replace("{d}", `${dayShort(slotDay(occ), t)} ${fmt(occ.startTime)}`)}</b>
            {comes ? (
              <>
                <button className="bd-link" onClick={() => skipToday(id)}>
                  {t("ad.skipToday")}
                </button>
                {others.length > 0 && (
                  <select
                    className="at-move"
                    value=""
                    onChange={(e) => {
                      const to = others.find((s) => s.id === e.target.value);
                      if (to) moveTo(id, to);
                    }}
                  >
                    <option value="">{t("ad.moveOnce")}</option>
                    {others.map((s) => (
                      <option key={s.id} value={s.id}>
                        {`${t(`day.full.${new Date(s.startTime).getDay()}`)} ${fmt(s.startTime)}`}
                      </option>
                    ))}
                  </select>
                )}
              </>
            ) : (
              <button className="bd-link" onClick={() => comeToday(id)}>
                {t("ad.comeToday")}
              </button>
            )}
          </>
        }
      />
    );
  };

  return { here, tag, daysButton, comeToday };
}

