import { useLang } from "@/i18n/LanguageContext";
import "./CoachingPlan.css";

interface Plan {
  goal?: string;
  skills?: string;
  emphasis?: string;
  successCriteria?: string;
}

const FIELDS: [keyof Plan, string][] = [
  ["goal", "coach.goal"],
  ["skills", "coach.skills"],
  ["emphasis", "coach.emphasis"],
  ["successCriteria", "coach.success"],
];

/** The coach's plan for a workout (goal, skills, emphasis, success criteria); renders nothing when none is filled. */
export default function CoachingPlan({ plan }: { plan?: Plan | null }) {
  const { t } = useLang();
  const filled = FIELDS.filter(([k]) => plan?.[k]?.trim());
  if (!plan || filled.length === 0) return null;
  return (
    <div className="cp">
      {filled.map(([k, label]) => (
        <p key={k}>
          <b>{t(label)}:</b> {plan[k]}
        </p>
      ))}
    </div>
  );
}
