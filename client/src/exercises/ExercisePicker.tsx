import { useEffect, useMemo, useState } from "react";
import type { Exercise, Muscle } from "@/shared/types";
import { EQUIPMENT_LIST, MUSCLE_LIST } from "@/shared/types";
import { useLang } from "@/i18n/LanguageContext";
import { searchExercises, useExerciseCatalog } from "./catalog";
import CustomExerciseDialog from "./CustomExerciseDialog";

const PAGE = 60;

interface Props {
  /** start filtered on this muscle */
  muscle: Muscle | null;
  /** choosing replaces an exercise (closes at once) instead of adding several */
  swap?: boolean;
  onAdd: (e: Exercise) => void;
  onClose: () => void;
}

/** Search the catalog by name, muscle and equipment; add several exercises, or create one of the organisation's own. */
export default function ExercisePicker({ muscle: startMuscle, swap, onAdd, onClose }: Props) {
  const { t } = useLang();
  const { all, ready, failed } = useExerciseCatalog();
  const [q, setQ] = useState("");
  const [muscle, setMuscle] = useState<Muscle | null>(startMuscle);
  const [equip, setEquip] = useState<string | null>(null);
  const [limit, setLimit] = useState(PAGE);
  const [added, setAdded] = useState<string[]>([]);
  const [custom, setCustom] = useState(false);

  const list = useMemo(() => searchExercises(all, q, muscle, equip), [all, q, muscle, equip]);

  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === "Escape" && !custom && onClose();
    document.addEventListener("keydown", esc);
    return () => document.removeEventListener("keydown", esc);
  }, [onClose, custom]);

  const choose = (e: Exercise) => {
    onAdd(e);
    if (swap) onClose();
    else setAdded((a) => [...a, e.id]);
  };

  return (
    <div className="st-ov" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="st-pk" role="dialog" aria-label={swap ? t("gx.swapTitle") : t("gx.addTitle")}>
        <div className="st-pk-head">
          <h3>{swap ? t("gx.swapTitle") : t("gx.addTitle")}</h3>
          <button className="st-x" onClick={onClose} aria-label={t("board.close")}>
            ✕
          </button>
        </div>
        <input
          className="st-input st-search"
          dir="ltr"
          autoFocus
          value={q}
          placeholder={t("gx.searchPh")}
          onChange={(e) => {
            setQ(e.target.value);
            setLimit(PAGE);
          }}
        />
        <div className="st-filters">
          <div className="st-chips">
            <small>{t("gx.muscle")}</small>
            {MUSCLE_LIST.map((m) => (
              <button key={m} className={`st-chip${muscle === m ? " on" : ""}`} onClick={() => (setMuscle(muscle === m ? null : m), setLimit(PAGE))}>
                {t(`mus.${m}`)}
              </button>
            ))}
          </div>
          <div className="st-chips">
            <small>{t("gx.equipment")}</small>
            {EQUIPMENT_LIST.map((k) => (
              <button key={k} className={`st-chip${equip === k ? " on" : ""}`} onClick={() => (setEquip(equip === k ? null : k), setLimit(PAGE))}>
                {t(`eq.${k}`)}
              </button>
            ))}
          </div>
        </div>
        <div className="st-pk-list">
          {!ready && !failed && <div className="st-empty">{t("gx.loading")}</div>}
          {failed && <div className="st-empty">{t("gx.loadFailed")}</div>}
          {ready && list.length === 0 && <div className="st-empty">{t("gx.noMatch").replace("{q}", q)}</div>}
          {list.slice(0, limit).map((e) => {
            const done = added.includes(e.id);
            return (
              <div key={e.id} className="st-pk-item">
                <div>
                  <b dir="ltr">{e.name}</b>
                  <div className="st-tags">
                    {e.primary.map((m) => (
                      <span key={m} className="st-tag p">
                        {t(`mus.${m}`)}
                      </span>
                    ))}
                    {e.secondary.map((m) => (
                      <span key={m} className="st-tag">
                        {t(`mus.${m}`)}
                      </span>
                    ))}
                    {e.custom && <span className="st-tag mine">{t("gx.mine")}</span>}
                    <span className="st-eq">· {t(`eq.${e.equipment}`)}</span>
                  </div>
                </div>
                <button className={`st-addb${done ? " done" : ""}`} onClick={() => choose(e)}>
                  {swap ? t("gx.choose") : done ? `${t("gx.added")} ✓` : `+ ${t("gx.addOne")}`}
                </button>
              </div>
            );
          })}
          {list.length > limit && (
            <button className="st-more" onClick={() => setLimit((l) => l + PAGE)}>
              {t("gx.showMore").replace("{n}", String(list.length - limit))}
            </button>
          )}
        </div>
        <div className="st-pk-foot">
          <small>{swap ? t("gx.swapHint") : added.length ? t("gx.addedN").replace("{n}", String(added.length)) : t("gx.countN").replace("{n}", String(list.length))}</small>
          <button className="st-mini" onClick={() => setCustom(true)}>
            + {t("gx.custom")}
          </button>
          <button className="st-btn primary" onClick={onClose}>
            {t("gx.done")}
          </button>
        </div>
      </div>
      {custom && (
        <CustomExerciseDialog
          name={q}
          onClose={() => setCustom(false)}
          onSaved={(e) => {
            setCustom(false);
            onAdd(e);
            onClose();
          }}
        />
      )}
    </div>
  );
}
