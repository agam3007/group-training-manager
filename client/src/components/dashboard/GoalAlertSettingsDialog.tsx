import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import type { GoalAlertRule, GoalAlertSettings, GoalPriority } from "@/shared/types";
import { getGoalAlertSettings, saveGoalAlertSettings } from "@/api/goals";
import { useLang } from "@/i18n/LanguageContext";
import "./RaceAlerts.css";

const PRIORITIES: GoalPriority[] = ["A", "B", "C"];

/** When each race priority (A / B / C) raises a dashboard alert. */
export default function GoalAlertSettingsDialog({ onClose, onSaved }: { onClose: () => void; onSaved: () => void }) {
  const { t } = useLang();
  const [settings, setSettings] = useState<GoalAlertSettings | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);

  useEffect(() => {
    getGoalAlertSettings()
      .then(setSettings)
      .catch(() => setError(true));
  }, []);

  const set = (p: GoalPriority, patch: Partial<GoalAlertRule>) =>
    setSettings((prev) => (prev ? { ...prev, [p]: { ...prev[p], ...patch } } : prev));
  const num = (v: string) => Math.max(0, Math.min(365, Math.round(Number(v) || 0)));

  const valid = (r: GoalAlertRule) => r.windowDays >= 1 && r.dangerDays <= r.warningDays && r.warningDays <= r.windowDays;
  const allValid = settings ? PRIORITIES.every((p) => valid(settings[p])) : false;

  const save = async () => {
    if (!settings) return;
    setBusy(true);
    setError(false);
    try {
      await saveGoalAlertSettings(settings);
      onSaved();
    } catch {
      setError(true);
      setBusy(false);
    }
  };

  return createPortal(
    <div className="ra-overlay" onMouseDown={onClose}>
      <div className="ra-dialog" onMouseDown={(e) => e.stopPropagation()} role="dialog" aria-modal="true">
        <div className="ra-dlg-head">
          <h3>{t("dash.alertSettings")}</h3>
          <button className="ra-x" onClick={onClose} aria-label={t("board.close")}>
            <X size={16} />
          </button>
        </div>
        <p className="ra-hint">{t("dash.alertSettingsHint")}</p>

        {settings && (
          <table className="ra-table">
            <thead>
              <tr>
                <th />
                <th>{t("dash.alertOn")}</th>
                <th>{t("dash.alertWindow")}</th>
                <th>{t("dash.alertWarning")}</th>
                <th>{t("dash.alertDanger")}</th>
              </tr>
            </thead>
            <tbody>
              {PRIORITIES.map((p) => {
                const r = settings[p];
                return (
                  <tr key={p} className={valid(r) ? "" : "bad"}>
                    <td>
                      <b>{t(`goal.priority.${p}`)}</b>
                    </td>
                    <td>
                      <input type="checkbox" checked={r.enabled} onChange={(e) => set(p, { enabled: e.target.checked })} />
                    </td>
                    <td>
                      <input type="number" min={1} max={365} value={r.windowDays} onChange={(e) => set(p, { windowDays: num(e.target.value) })} />
                    </td>
                    <td>
                      <input type="number" min={0} max={365} value={r.warningDays} onChange={(e) => set(p, { warningDays: num(e.target.value) })} />
                    </td>
                    <td>
                      <input type="number" min={0} max={365} value={r.dangerDays} onChange={(e) => set(p, { dangerDays: num(e.target.value) })} />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
        {settings && !allValid && <div className="ra-error">{t("dash.alertInvalid")}</div>}
        {error && <div className="ra-error">{t("board.error")}</div>}

        <div className="ra-actions">
          <button className="ra-btn" onClick={onClose}>
            {t("board.close")}
          </button>
          <button className="ra-btn primary" disabled={busy || !settings || !allValid} onClick={save}>
            {t("common.save")}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}
