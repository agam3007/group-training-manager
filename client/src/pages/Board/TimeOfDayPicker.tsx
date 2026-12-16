import { TIME_OF_DAY, type TimeOfDay } from "@/shared/types";
import { useLang } from "@/i18n/LanguageContext";

/**
 * When a personal session happens: an exact hour ("") or only a part of the day (morning / noon / evening / some time
 * during the day). The athlete fits it into their own day; a group session always has an hour.
 */
export default function TimeOfDayPicker({ value, onChange }: { value: TimeOfDay | ""; onChange: (v: TimeOfDay | "") => void }) {
  const { t } = useLang();
  const options: (TimeOfDay | "")[] = ["", ...TIME_OF_DAY];
  return (
    <div className="bd-todseg" role="radiogroup" aria-label={t("tod.label")}>
      {options.map((o) => (
        <button key={o || "exact"} type="button" role="radio" aria-checked={value === o} className={value === o ? "on" : ""} onClick={() => onChange(o)}>
          {o ? t(`tod.${o}`) : t("tod.exact")}
        </button>
      ))}
    </div>
  );
}
