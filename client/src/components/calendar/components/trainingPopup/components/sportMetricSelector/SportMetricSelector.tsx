import type { TrainingType } from "@/shared/types";
import { useLang } from "@/i18n/LanguageContext";
import "./SportMetricSelector.css";

interface Props {
  sport: TrainingType;
  onSportChange?: (sport: TrainingType) => void;
  metrics?: {
    runFormat?: "time" | "distance";
    bikeMetric?: "time" | "distance" | "power" | "hr";
    swimPoolSize?: number;
    swimUnit?: "m" | "km" | "yard" | "mile";
    runUnit?: "km" | "mile";
    bikeUnit?: "km" | "mile";
    useHR?: boolean;
    usePace?: boolean;
    usePower?: boolean;
    thresholdPace?: number;
    thresholdHR?: number;
    targetRange?: "range" | "target";
  };
  onMetricsChange?: (metrics: any) => void;
}

const TYPES: { id: TrainingType; icon: string }[] = [
  { id: "swim", icon: "🏊" },
  { id: "bike", icon: "🚴" },
  { id: "run", icon: "🏃" },
  { id: "gym", icon: "🏋️" },
];

/** Segmented sport picker: the chosen sport shows its name, the others only their icon. */
export default function SportMetricSelector({ sport, onSportChange }: Props) {
  const { t } = useLang();
  return (
    <div className="tp-sport" role="group" aria-label={t("board.sport")}>
      {TYPES.map((x) => (
        <button
          key={x.id}
          type="button"
          className={sport === x.id ? "on" : ""}
          title={t(`lib.sport.${x.id}`)}
          aria-pressed={sport === x.id}
          onClick={() => onSportChange?.(x.id)}
        >
          {x.icon}
          {sport === x.id && <span>{t(`lib.sport.${x.id}`)}</span>}
        </button>
      ))}
    </div>
  );
}
