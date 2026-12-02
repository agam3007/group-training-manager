import { useLang } from "@/i18n/LanguageContext";
import "./CoachingPlan.css";

interface Plan {
  goal?: string;
  skills?: string;
  emphasis?: string;
  successCriteria?: string;
  levels?: string[];
  audience?: string;
}

const FIELDS: ["goal" | "skills" | "emphasis" | "successCriteria", string][] = [
  ["goal", "coach.goal"],
  ["skills", "coach.skills"],
  ["emphasis", "coach.emphasis"],
  ["successCriteria", "coach.success"],
];

/** The coach's plan for a workout (goal, skills, emphasis, success criteria); renders nothing when none is filled. */
export default function CoachingPlan({ plan }: { plan?: Plan | null }) {
  const { t } = useLang();
  const filled = FIELDS.filter(([k]) => plan?.[k]?.trim());
  const who = [(plan?.levels ?? []).map((l) => t(`lvl.${l}`)).join(", "), plan?.audience?.trim() ?? ""].filter(Boolean).join(" · ");
  if (!plan || (filled.length === 0 && !who)) return null;
  return (
    <div className="cp">
      {who && (
        <p>
          <b>{t("coach.level")}:</b> {who}
        </p>
      )}
      {filled.map(([k, label]) => {
        const lines = (plan[k] ?? "").split("\n").map((l) => l.trim()).filter(Boolean);
        return k !== "goal" && lines.length > 1 ? (
          <div key={k}>
            <b>{t(label)}:</b>
            <ol>
              {lines.map((l, i) => (
                <li key={i}>{l}</li>
              ))}
            </ol>
          </div>
        ) : (
          <p key={k}>
            <b>{t(label)}:</b> {plan[k]}
          </p>
        );
      })}
    </div>
  );
}
