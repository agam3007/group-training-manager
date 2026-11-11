import { useState, useEffect, useCallback } from "react";
import { AlertTriangle, Heart, XCircle, PhoneOff } from "lucide-react";
import type { AthleteCheckInStatus } from "@/shared/types";
import type { Note } from "@/shared/types/note";
import CheckInResolveModal from "./CheckInResolveModal";
import { resolveCheckIn } from "@/api/attendance";
import "./AthleteCheckIns.css";
import { getNotesByTarget } from "@/api/notes";
import { useLang } from "@/i18n/LanguageContext";

interface Props {
  athletes: AthleteCheckInStatus[];
  onAthleteResolved?: (athleteId: string) => void;
}

export default function AthleteCheckins({
  athletes: initialAthletes,
  onAthleteResolved,
}: Props) {
  const [athletes, setAthletes] = useState(initialAthletes);
  const [selectedAthlete, setSelectedAthlete] = useState<AthleteCheckInStatus | null>(null);
  const [recentNotes, setRecentNotes] = useState<Note[]>([]);
  const { t } = useLang();

  // the list is re-fetched by the dashboard after attendance is saved
  useEffect(() => {
    setAthletes(initialAthletes);
  }, [initialAthletes]);

  const handleAthleteClick = useCallback(
    async (athlete: AthleteCheckInStatus) => {
      setSelectedAthlete(athlete);
      try {
        const notes = await getNotesByTarget("ATHLETE", athlete.athleteId);
        setRecentNotes(notes);
      } catch (err) {
        console.error("Failed to fetch athlete notes:", err);
        setRecentNotes([]);
      }
    },
    []
  );

  const handleResolveCheckIn = useCallback(
    async () => {
      if (!selectedAthlete) return;

      try {
        await resolveCheckIn(selectedAthlete.athleteId);

        // Optimistic update: remove athlete from the list
        setAthletes((prev) =>
          prev.filter((a) => a.athleteId !== selectedAthlete.athleteId)
        );

        // Notify parent component if callback provided
        onAthleteResolved?.(selectedAthlete.athleteId);

        setSelectedAthlete(null);
        setRecentNotes([]);
      } catch (err) {
        throw err;
      }
    },
    [selectedAthlete, onAthleteResolved]
  );

  const getReasonsText = (athlete: AthleteCheckInStatus): string => {
    const reasons: string[] = [];

    if (athlete.reasons.missedSessions) {
      reasons.push(
        t("dash.reason.missed").replace("{n}", String(athlete.reasons.missedSessions.count))
      );
    }

    if (athlete.reasons.recentInjury) {
      reasons.push(t("dash.reason.injured"));
    }

    if (athlete.reasons.noContact) {
      reasons.push(
        t("dash.reason.noContact").replace("{n}", String(athlete.reasons.noContact.daysSinceContact))
      );
    }

    return reasons.join(" · ");
  };

  const daysSince = (d?: Date | string) =>
    d ? Math.max(0, Math.floor((Date.now() - new Date(d).getTime()) / 86_400_000)) : null;

  // "when" line under the reason, like the wireframe
  const getWhenText = (athlete: AthleteCheckInStatus): string | null => {
    const r = athlete.reasons;
    const n = daysSince(r.recentInjury?.reportedAt ?? r.missedSessions?.lastSessionDate ?? r.noContact?.lastContactDate);
    if (n === null) return null;
    return n === 0 ? t("dash.today") : t("dash.daysAgo").replace("{n}", String(n));
  };

  // The leading reason decides the icon, mirroring the wireframe's red/yellow items
  const ReasonIcon = ({ athlete }: { athlete: AthleteCheckInStatus }) => {
    const Icon = athlete.reasons.recentInjury
      ? Heart
      : athlete.reasons.missedSessions
        ? XCircle
        : PhoneOff;
    return <Icon size={16} />;
  };

  return (
    <>
      <div className="attn">
        <div className="attn-head">
          <h3>
            <AlertTriangle size={16} className="attn-head-icon" />
            {t("dash.attention")}
          </h3>
          {athletes.length > 0 && <span className="attn-count">{athletes.length}</span>}
        </div>

        {athletes.length === 0 && <div className="attn-empty">{t("dash.noAttention")}</div>}

        {athletes.map((athlete) => (
          <div
            key={athlete.athleteId}
            className="attn-item"
            onClick={() => handleAthleteClick(athlete)}
          >
            <div className={`attn-icon ${athlete.risk === "danger" ? "red" : "yellow"}`}>
              <ReasonIcon athlete={athlete} />
            </div>
            <div className="attn-body">
              <div className="attn-title">{athlete.athleteName}</div>
              <div className="attn-desc">{getReasonsText(athlete)}</div>
              {getWhenText(athlete) && <div className="attn-when">{getWhenText(athlete)}</div>}
            </div>
          </div>
        ))}
      </div>

      {selectedAthlete && (
        <CheckInResolveModal
          athlete={selectedAthlete}
          recentNotes={recentNotes}
          onResolve={handleResolveCheckIn}
          onClose={() => {
            setSelectedAthlete(null);
            setRecentNotes([]);
          }}
        />
      )}
    </>
  );
}
