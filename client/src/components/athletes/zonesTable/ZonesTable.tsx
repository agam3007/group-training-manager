import { useLang } from "@/i18n/LanguageContext";
import "./ZonesTable.css";
type Props = {
  zones: any;
  sport: "run" | "bike" | "swim" | "gym";
};

export default function ZonesTable({ zones, sport }: Props) {
  const { t } = useLang();
  if (!zones || !zones[sport]) {
    return <p className="zones-note">{t("ap.zonesEmpty")}</p>;
  }

  const rpe = ["1-2", "3-4", "5-6", "7", "8", "9", "10"];

  const sportZones = zones?.[sport];
  const getRanges = (arr?: number[]) => {
    if (!arr || arr.length === 0) return [];

    const ranges = [];

    for (let i = 0; i < arr.length; i++) {
      const min = i === 0 ? 0 : arr[i - 1];
      const max = arr[i];

      ranges.push({
        min: Math.round(min),
        max: Math.round(max),
      });
    }

    return ranges;
  };

  // the first (easiest) pace zone is open-ended: "4:50+" rather than "-"
  const paceRange = (z: { min: number; max: number }) =>
    z.min === 0 ? `${formatPace(z.max)}+` : `${formatPace(z.min)}-${formatPace(z.max)}`;

  const paceRanges = getRanges(sportZones?.pace);
  const hrRanges = getRanges(sportZones?.hr);
  const powerRanges = getRanges(sportZones?.power);

  // בחירת נתונים לפי ספורט
  let rows: any[] = [];
  let columns: string[] = [];

  if (sport === "run") {
    rows = paceRanges;
    columns = ["RPE", t("tm.pace"), t("tm.hr"), t("tm.zone")];
  }

  if (sport === "bike") {
    rows = powerRanges;
    columns = ["RPE", t("tm.power"), t("tm.hr"), t("tm.zone")];
  }

  if (sport === "swim") {
    rows = paceRanges;
    columns = ["RPE", t("tm.pace"), t("tm.zone")];
  }

  if (sport === "gym") {
    return <p className="zones-note">{t("ap.gymSoon")}</p>;
  }

  if (!rows.length) {
    return <p className="zones-note">{t("ap.zonesEmpty")}</p>;
  }

  return (
    <table className="zones-table">
      <thead>
        <tr>
          {columns.map((c) => (
            <th key={c}>{c}</th>
          ))}
        </tr>
      </thead>

      <tbody>
        {rows.map((z, i) => (
          <tr key={i}>
            {/* RPE */}
            <td>{rpe[i]}</td>

            {/* RUN */}
            {sport === "run" && (
              <>
                <td dir="ltr">{paceRange(z)}</td>

                <td dir="ltr">
                  {hrRanges[i] ? `${hrRanges[i].min}-${hrRanges[i].max}` : "-"}
                </td>
              </>
            )}

            {/* BIKE */}
            {sport === "bike" && (
              <>
                <td dir="ltr">
                  {Math.round(z.min)}-{Math.round(z.max)}
                </td>

                <td dir="ltr">
                  {hrRanges[i] ? `${hrRanges[i].min}-${hrRanges[i].max}` : "-"}
                </td>
              </>
            )}

            {/* SWIM */}
            {sport === "swim" && (
              <td dir="ltr">{paceRange(z)}</td>
            )}

            {/* ZONE */}
            <td
              style={{
                color: i < 2 ? "green" : i < 4 ? "orange" : "red",
              }}
            >
              Z{i + 1}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/* -------- FORMAT PACE -------- */

function formatPace(sec: number) {
  if (!sec) return "-";

  const minutes = Math.floor(sec / 60);
  const seconds = Math.round(sec % 60);

  return `${minutes}:${seconds.toString().padStart(2, "0")}`;
}
