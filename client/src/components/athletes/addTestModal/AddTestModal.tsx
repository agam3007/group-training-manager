import { useEffect, useState } from "react";
import {
  ZONES_CONFIG,
  buildZones,
  type SportType,
  type MethodType,
} from "../../../types/zoneConfig";
import { useLang } from "@/i18n/LanguageContext";
import "../athleteModals.css";

type Props = {
  onAdd: (test: any) => void;
  onClose: () => void;
};

type ZoneType = "3" | "5" | "7";

export default function AddTestModal({ onAdd, onClose }: Props) {
  const { t } = useLang();
  const [error, setError] = useState("");
  const [sport, setSport] = useState<SportType>("run");
  const [method, setMethod] = useState<MethodType>("threshold");
  const [testType, setTestType] = useState<string>("");

  const [zoneCount, setZoneCount] = useState<ZoneType>("5");

  const [inputMode, setInputMode] = useState<"time" | "pace">("time");

  const [minutes, setMinutes] = useState("");
  const [seconds, setSeconds] = useState("");

  const [paceMin, setPaceMin] = useState("");
  const [paceSec, setPaceSec] = useState("");

  const [hr, setHr] = useState("");
  const [power, setPower] = useState("");

  const [zones, setZones] = useState<any>(null);

  const [customZones, setCustomZones] = useState<any>({
    pace: [60, 70, 80, 90, 100],
    hr: [60, 70, 80, 90, 100],
    power: [60, 70, 80, 90, 100],
  });

  const [distance, setDistance] = useState("");
  const [cssMode, setCssMode] = useState<"time" | "pace">("time");
  const [css400Min, setCss400Min] = useState("");
  const [css400Sec, setCss400Sec] = useState("");

  const [css200Min, setCss200Min] = useState("");
  const [css200Sec, setCss200Sec] = useState("");

  useEffect(() => {
    if (method === "custom") {
      const count = Number(zoneCount);

      setCustomZones({
        pace: Array(count).fill(60),
        hr: Array(count).fill(60),
        power: Array(count).fill(60),
      });
    }
  }, [zoneCount, method]);

  /* 🔥 METHODS לפי SPORT */
  const methodOptions = Object.keys(ZONES_CONFIG[sport] || {}) as MethodType[];

  /* 🔥 TESTS לפי SPORT+METHOD */
  const testOptions = Object.keys(ZONES_CONFIG[sport]?.[method]?.tests || {});

  /* 🔄 כשמשנים sport */
  useEffect(() => {
    const methods = Object.keys(ZONES_CONFIG[sport] || {}) as MethodType[];

    setMethod(methods[0] || "threshold");
  }, [sport]);

  /* 🔄 כשמשנים method */
  useEffect(() => {
    const tests = Object.keys(ZONES_CONFIG[sport]?.[method]?.tests || {});

    setTestType(tests[0] || "");
  }, [sport, method]);

  /* -------- DISTANCE -------- */

  const getDistance = () => {
    if (testType === "5k") return 5;
    if (testType === "10k") return 10;
    if (testType === "400m") return 0.4;
    if (testType === "1k") return 1;
    return 1;
  };

  /* -------- CALCULATE -------- */

  const calculate = () => {
    setError("");
    let pace = 0;
    let result: any;

    if (sport !== "bike") {
      if (inputMode === "time") {
        const total = Number(minutes) * 60 + Number(seconds);

        let dist = getDistance();
        if (sport === "swim") {
          if (method === "custom" && distance) {
            dist = Number(distance) / 100;
          } else {
            dist = dist * 10;
          }
          pace = total / dist;
        } else {
          // 🏃 run (km)
          if (method === "custom" && distance) {
            dist = Number(distance);
          }

          pace = total / dist;
        }
      } else {
        pace = Number(paceMin) * 60 + Number(paceSec);
      }
    }

    if (method === "custom") {
      result = {};

      if (showPace) {
        result.pace = customZones.pace.map((f: number) => pace / (f / 100));
      }

      if (showHR) {
        result.hr = customZones.hr.map((f: number) => Number(hr) * (f / 100));
      }

      if (showPower) {
        result.power = customZones.power.map(
          (f: number) => Number(power) * (f / 100),
        );
      }
    } else {
      if (sport === "swim" && testType === "css") {
        const t400 = Number(css400Min) * 60 + Number(css400Sec);

        const t200 = Number(css200Min) * 60 + Number(css200Sec);

        if (!t400 || !t200) {
          setError(t("tm.cssMissing"));
          return;
        }

        if (cssMode === "time") {
          // classic formula
          pace = (t400 - t200) / 2;
        } else {
          // אם הכניס pace ל־100m
          // צריך להפוך לזמן כולל קודם

          const total400 = t400 * 4;
          const total200 = t200 * 2;

          pace = (total400 - total200) / 2;
        }
      }
      result = buildZones({
        sport,
        method,
        testType,
        pace,
        hr: hr ? Number(hr) : undefined,
        power: power ? Number(power) : undefined,
      });
    }

    setZones(result);
  };

  /* -------- UPDATE ZONE -------- */

  const updateZone = (
    key: "pace" | "hr" | "power",
    index: number,
    value: number,
  ) => {
    const copy = { ...zones };
    copy[key][index] = value;
    setZones(copy);
  };

  /* -------- SAVE -------- */

  const submit = () => {
    if (!zones) return;

    let value = 0;

    if (sport === "bike") {
      value = Number(power);
    } else if (sport === "swim" && testType === "css") {
      value = Math.round(
        zones.pace[3] || zones.pace[zones.pace.length - 1] || 0,
      );
    } else {
      value = Number(minutes) * 60 + Number(seconds);
    }

    onAdd({
      id: Date.now().toString(),
      sport,
      type: testType,
      method,
      value,
      date: new Date().toISOString(),
      zones,
    });

    onClose();
  };

  /* 🔥 DISPLAY LOGIC */

  const showPace =
    sport !== "bike" &&
    method !== "max" &&
    !(sport === "swim" && testType === "css");
  const showHR = method !== "race" && sport !== "swim";
  const showPower = sport === "bike";
  const showDistance = method === "custom" && showPace && inputMode === "time";

  const testLabel = (key: string) => ZONES_CONFIG[sport]?.[method]?.tests?.[key]?.label ?? key.toUpperCase();

  const timeInput = (min: string, setMin: (v: string) => void, sec: string, setSec: (v: string) => void) => (
    <div className="am-time">
      <input inputMode="numeric" placeholder={t("tm.min")} value={min} onChange={(e) => setMin(e.target.value)} />
      <span>:</span>
      <input inputMode="numeric" placeholder={t("tm.sec")} value={sec} onChange={(e) => setSec(e.target.value)} />
    </div>
  );

  return (
    <div className="am-overlay" onClick={onClose}>
      <div className="am-dialog large" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true">
        <div className="am-head">
          <h3>{t("tm.title")}</h3>
          <button className="am-x" onClick={onClose} aria-label={t("groups.cancel")}>
            ×
          </button>
        </div>
        <p className="am-hint">{t("tm.intro")}</p>

        <div className="am-row3">
          <div>
            <label>{t("groups.sport")}</label>
            <select value={sport} onChange={(e) => setSport(e.target.value as SportType)}>
              <option value="run">{t("group.sport.run")}</option>
              <option value="bike">{t("group.sport.bike")}</option>
              <option value="swim">{t("group.sport.swim")}</option>
            </select>
          </div>
          <div>
            <label>{t("tm.method")}</label>
            <select value={method} onChange={(e) => setMethod(e.target.value as MethodType)}>
              {methodOptions.map((m) => (
                <option key={m} value={m}>
                  {t(`tm.method.${m}`)}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label>{t("tm.test")}</label>
            <select value={testType} onChange={(e) => setTestType(e.target.value)}>
              {testOptions.map((k) => (
                <option key={k} value={k}>
                  {testLabel(k)}
                </option>
              ))}
            </select>
          </div>
        </div>

        {sport === "swim" && testType === "css" && (
          <div className="am-block">
            <h4>{t("tm.cssTitle")}</h4>
            <select value={cssMode} onChange={(e) => setCssMode(e.target.value as any)}>
              <option value="time">{t("tm.totalTime")}</option>
              <option value="pace">{t("tm.pace100")}</option>
            </select>
            <div className="am-row2">
              <div>
                <label>400m</label>
                {timeInput(css400Min, setCss400Min, css400Sec, setCss400Sec)}
              </div>
              <div>
                <label>200m</label>
                {timeInput(css200Min, setCss200Min, css200Sec, setCss200Sec)}
              </div>
            </div>
          </div>
        )}

        {showPace && (
          <div className="am-block">
            <label>{t("tm.result")}</label>
            <select value={inputMode} onChange={(e) => setInputMode(e.target.value as any)}>
              <option value="time">{t("tm.totalTime")}</option>
              <option value="pace">{sport === "swim" ? t("tm.pace100") : t("tm.paceKm")}</option>
            </select>

            {inputMode === "time" && timeInput(minutes, setMinutes, seconds, setSeconds)}
            {showDistance && (
              <input
                type="number"
                placeholder={sport === "swim" ? t("tm.distanceM") : t("tm.distanceKm")}
                value={distance}
                onChange={(e) => setDistance(e.target.value)}
              />
            )}
            {inputMode === "pace" && timeInput(paceMin, setPaceMin, paceSec, setPaceSec)}
          </div>
        )}

        {(showPower || showHR) && (
          <div className="am-row2">
            {showPower && (
              <div>
                <label>{t("tm.watts")}</label>
                <input inputMode="numeric" value={power} onChange={(e) => setPower(e.target.value)} />
              </div>
            )}
            {showHR && (
              <div>
                <label>{t("tm.avgHR")}</label>
                <input inputMode="numeric" value={hr} onChange={(e) => setHr(e.target.value)} />
              </div>
            )}
          </div>
        )}

        {method === "custom" && (
          <div className="am-block">
            <div className="am-row2">
              <div>
                <label>{t("tm.zoneCount")}</label>
                <select value={zoneCount} onChange={(e) => setZoneCount(e.target.value as ZoneType)}>
                  <option value="3">3</option>
                  <option value="5">5</option>
                  <option value="7">7</option>
                </select>
              </div>
            </div>

            <h4>{t("tm.customPct")}</h4>
            <table className="am-table">
              <thead>
                <tr>
                  <th>{t("tm.zone")}</th>
                  {showPace && <th>{t("tm.pace")} %</th>}
                  {showHR && <th>{t("tm.hr")} %</th>}
                  {showPower && <th>{t("tm.power")} %</th>}
                </tr>
              </thead>
              <tbody>
                {Array.from({ length: Number(zoneCount) }, (_, i) => (
                  <tr key={i}>
                    <td>Z{i + 1}</td>
                    {(["pace", "hr", "power"] as const)
                      .filter((k) => (k === "pace" ? showPace : k === "hr" ? showHR : showPower))
                      .map((k) => (
                        <td key={k}>
                          <input
                            value={customZones[k][i]}
                            onChange={(e) => {
                              const copy = { ...customZones };
                              copy[k][i] = Number(e.target.value);
                              setCustomZones(copy);
                            }}
                          />
                        </td>
                      ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {error && <div className="am-error">{error}</div>}

        <button className="am-btn" onClick={calculate}>
          {t("tm.calculate")}
        </button>

        {zones && <ZonesPreview zones={zones} onChange={updateZone} />}

        <div className="am-actions">
          <button className="am-btn" onClick={onClose}>
            {t("groups.cancel")}
          </button>
          <button className="am-btn primary" onClick={submit} disabled={!zones}>
            {t("poolside.save")}
          </button>
        </div>
      </div>
    </div>
  );
}

/* -------- PREVIEW -------- */

function ZonesPreview({ zones, onChange }: any) {
  const { t } = useLang();

  const format = (key: string, v: number) => {
    if (key === "power") return `${Math.round(v)}w`;
    if (key === "hr") return `${Math.round(v)}`;

    // pace
    const m = Math.floor(v / 60);
    const s = Math.round(v % 60);
    return `${m}:${s.toString().padStart(2, "0")}`;
  };

  const keys = Object.keys(zones);
  if (!keys.length) return null;

  return (
    <div className="am-block">
      <h4>{t("tm.suggested")}</h4>
      <table className="am-table">
        <thead>
          <tr>
            <th>{t("tm.zone")}</th>
            {keys.map((k) => (
              <th key={k}>{t(`tm.${k}`)}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {zones[keys[0]].map((_: any, i: number) => (
            <tr key={i}>
              <td>Z{i + 1}</td>
              {keys.map((k) => (
                <td key={k}>
                  <ZoneCell text={format(k, zones[k][i])} pace={k === "pace"} onCommit={(v) => onChange(k, i, v)} />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      <div className="am-hint">{t("tm.suggestedHint")}</div>
    </div>
  );
}

/** Shows a formatted value; parses "m:ss" (pace) or a plain number when editing is finished. */
function ZoneCell({ text, pace, onCommit }: { text: string; pace: boolean; onCommit: (value: number) => void }) {
  const [draft, setDraft] = useState<string | null>(null);

  const commit = () => {
    if (draft === null) return;
    const clean = draft.replace(/[^\d:.]/g, "");
    const value = pace && clean.includes(":") ? Number(clean.split(":")[0]) * 60 + Number(clean.split(":")[1]) : Number(clean);
    if (isFinite(value) && value > 0) onCommit(value);
    setDraft(null);
  };

  return (
    <input
      value={draft ?? text}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => e.key === "Enter" && commit()}
    />
  );
}
