import type { TrainingType } from "@/shared/types";
import { useLang } from "@/i18n/LanguageContext";
import { SESSION_SPORTS, SPORT_ICON } from "./boardUtils";

/**
 * What a session is, before its workout is written: swim / run / bike, more than one = a combined session (e.g. a
 * brick). The weekly load counts sessions per sport from it.
 */
export default function SportPicker({ value, onChange, disabled }: { value: TrainingType[]; onChange: (v: TrainingType[]) => void; disabled?: boolean }) {
  const { t } = useLang();
  return (
    <div className="bd-sportseg" role="group" aria-label={t("sp.label")}>
      {SESSION_SPORTS.map((sp) => {
        const on = value.includes(sp);
        return (
          <button
            key={sp}
            type="button"
            aria-pressed={on}
            disabled={disabled}
            className={on ? "on" : ""}
            onClick={() => onChange(on ? value.filter((x) => x !== sp) : [...value, sp])}
          >
            {SPORT_ICON[sp]} {t(`lib.sport.${sp}`)}
          </button>
        );
      })}
    </div>
  );
}
