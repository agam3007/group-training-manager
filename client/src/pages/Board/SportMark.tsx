import type { SessionOccurrence } from "@/shared/types";
import { useLang } from "@/i18n/LanguageContext";
import { SPORT_ICON, sessionSports, shownTraining } from "./boardUtils";

/** The sport of a session's block at a glance: its icon (two for a combined session), the names on hover. */
export default function SportMark({ occ, athleteView }: { occ: SessionOccurrence; athleteView: boolean }) {
  const { t } = useLang();
  const sports = sessionSports(occ, shownTraining(occ, athleteView)).filter((sp) => SPORT_ICON[sp]);
  if (!sports.length) return null;
  const names = sports.map((sp) => t(`lib.sport.${sp}`)).join(" + ");
  return (
    <span className={`bd-sport${sports.length > 1 ? " multi" : ""}`} title={names} aria-label={names} role="img">
      {sports.map((sp) => (
        <span key={sp} className={`bd-sport-i sp-${sp}`}>
          {SPORT_ICON[sp]}
        </span>
      ))}
    </span>
  );
}
