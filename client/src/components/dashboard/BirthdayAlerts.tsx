import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Cake } from "lucide-react";
import { getBirthdays, type BirthdayItem } from "@/api/dashboard";
import { useLang } from "@/i18n/LanguageContext";
import "./RaceAlerts.css";

/** Birthdays in the next 7 days, athletes and staff. */
export default function BirthdayAlerts() {
  const { t, lang } = useLang();
  const navigate = useNavigate();
  const [items, setItems] = useState<BirthdayItem[]>([]);

  useEffect(() => {
    getBirthdays()
      .then(setItems)
      .catch(() => setItems([])); // an optional card: the dashboard works without it
  }, []);

  return (
    <div className="ra">
      <div className="ra-head">
        <h3>
          <Cake size={16} /> {t("dash.birthdays")}
        </h3>
      </div>
      {items.length === 0 && <div className="ra-empty">{t("dash.noBirthdays")}</div>}
      {items.map((b) => (
        <div key={`${b.kind}-${b.id}`} className={`ra-item${b.daysLeft === 0 ? " today" : ""}`} onClick={() => navigate(b.kind === "athlete" ? `/athletes/${b.id}` : `/staff/${b.id}`)}>
          <div className="ra-days">
            {b.daysLeft === 0 ? (
              <b>🎂</b>
            ) : (
              <>
                <b>{b.daysLeft}</b>
                <span>{t("dash.days")}</span>
              </>
            )}
          </div>
          <div className="ra-main">
            <div className="ra-title">
              {b.name}
              <span className="ra-kind">{t(b.kind === "athlete" ? "dash.bdayAthlete" : "dash.bdayStaff")}</span>
            </div>
            <div className="ra-sub">
              {[b.daysLeft === 0 ? t("dash.bdayToday") : new Date(`${b.date}T12:00:00`).toLocaleDateString(lang, { day: "numeric", month: "long" }), b.turning ? t("dash.bdayTurning").replace("{n}", String(b.turning)) : ""]
                .filter(Boolean)
                .join(" · ")}
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}
