import { useState } from "react";
import { X } from "lucide-react";
import { useLang } from "@/i18n/LanguageContext";
import "../athleteModals.css";

type Props = {
  onClose: () => void;
  onAdd: (goal: any) => void;
};

export default function AddGoalModal({ onClose, onAdd }: Props) {
  const { t } = useLang();
  const [title, setTitle] = useState("");
  const [type, setType] = useState<"general" | "race">("general");

  const [raceName, setRaceName] = useState("");
  const [location, setLocation] = useState("");
  const [date, setDate] = useState("");
  const [target, setTarget] = useState("");

  const handleAdd = () => {
    onAdd({
      id: Date.now().toString(),
      title: title.trim(),
      type,
      raceName: type === "race" ? raceName : null,
      location: type === "race" ? location : null,
      date: type === "race" ? date : null,
      target,
      createdAt: new Date().toISOString(),
      done: false,
    });
  };

  return (
    <div className="am-overlay" onClick={onClose}>
      <div className="am-dialog" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true">
        <div className="am-head">
          <h3>{t("gm.title")}</h3>
          <button className="am-x" onClick={onClose} aria-label={t("groups.cancel")}>
            <X size={18} />
          </button>
        </div>

        <label>{t("gm.type")}</label>
        <select value={type} onChange={(e) => setType(e.target.value as "general" | "race")}>
          <option value="general">{t("gm.general")}</option>
          <option value="race">{t("gm.race")}</option>
        </select>

        <label>{t("gm.goalTitle")}</label>
        <input value={title} onChange={(e) => setTitle(e.target.value)} autoFocus />

        {type === "race" && (
          <>
            <label>{t("gm.raceName")}</label>
            <input value={raceName} onChange={(e) => setRaceName(e.target.value)} />

            <div className="am-row2">
              <div>
                <label>{t("gd.goalLocation")}</label>
                <input value={location} onChange={(e) => setLocation(e.target.value)} />
              </div>
              <div>
                <label>{t("gd.goalDate")}</label>
                <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
              </div>
            </div>
          </>
        )}

        <label>{t("gm.target")}</label>
        <input placeholder={t("gm.targetHint")} value={target} onChange={(e) => setTarget(e.target.value)} />

        <div className="am-actions">
          <button className="am-btn" onClick={onClose}>
            {t("groups.cancel")}
          </button>
          <button className="am-btn primary" onClick={handleAdd} disabled={!title.trim()}>
            {t("gm.add")}
          </button>
        </div>
      </div>
    </div>
  );
}
