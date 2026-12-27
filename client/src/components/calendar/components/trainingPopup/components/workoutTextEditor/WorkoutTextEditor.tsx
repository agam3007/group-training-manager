import { useState, useRef, useEffect, type ReactNode } from "react";
import type { WorkoutStep, TrainingType } from "@/shared/types";
import { parseWorkoutText, workoutStepsToText } from "../../utils/"; // Update path as needed
import { PilcrowLeft, PilcrowRight } from "lucide-react";
import { useLang } from "@/i18n/LanguageContext";
import "./WorkoutTextEditor.css";

const DIR_KEY = "gtm_editor_dir";

interface Props {
  steps: WorkoutStep[];
  setSteps: React.Dispatch<React.SetStateAction<WorkoutStep[]>>;
  sport: TrainingType;
  /** extra links shown in the row under the text (block actions) */
  children?: ReactNode;
  /** row above the text (sport picker); the writing-direction toggle sits at its end */
  head?: ReactNode;
  /** reads the text instead of the workout parser (gym: exercise lines written by the exercise table) */
  parse?: (text: string, sport: TrainingType) => { blocks: WorkoutStep[]; errors: string[] };
}

export default function WorkoutTextEditor({ steps, setSteps, sport, children, head, parse }: Props) {
  const [help, setHelp] = useState(false);
  const { t, dir: uiDir } = useLang();
  // writing direction of the text box: remembered per browser, defaults to the app language
  const [dir, setDir] = useState<"rtl" | "ltr">(() => {
    try {
      const saved = localStorage.getItem(DIR_KEY);
      if (saved === "rtl" || saved === "ltr") return saved;
    } catch {
      /* storage unavailable */
    }
    return uiDir === "rtl" ? "rtl" : "ltr";
  });
  const flipDir = () => {
    const next = dir === "rtl" ? "ltr" : "rtl";
    setDir(next);
    try {
      localStorage.setItem(DIR_KEY, next);
    } catch {
      /* storage unavailable */
    }
  };
  const [text, setText] = useState<string>(() => workoutStepsToText(steps as any).trim());
  const [errors, setErrors] = useState<string[]>([]);
  const typingTimeout = useRef<ReturnType<typeof setTimeout> | null>(null);
  const textAreaRef = useRef<HTMLTextAreaElement>(null);
  // steps this editor produced itself: only a change from outside (added block, dropped preset) rewrites the text
  const ownSteps = useRef<WorkoutStep[]>(steps);

  useEffect(() => {
    if (steps === ownSteps.current) return;
    ownSteps.current = steps;
    setText(workoutStepsToText(steps as any).trim());
  }, [steps]);

  const handleParse = (value: string) => {
    if (typingTimeout.current) clearTimeout(typingTimeout.current);
    if (!value.trim()) {
      const none: WorkoutStep[] = [];
      ownSteps.current = none;
      setSteps(none);
      setErrors([]);
      return;
    }

    try {
      const { blocks, errors: parseErrors } = parse ? parse(value, sport) : parseWorkoutText(value, sport);
      setErrors(parseErrors);

      if (parseErrors.length === 0) {
        ownSteps.current = blocks as any;
        setSteps(blocks as any);
      }
    } catch (error) {
      if (error instanceof Error) {
        setErrors([error.message]);
      }
    }
  };

  useEffect(() => {
    return () => {
      if (typingTimeout.current) clearTimeout(typingTimeout.current);
    };
  }, []);

  return (
    <div className="tp-editor">
      <div className="tp-seg-head">
        {head}
        <button
          type="button"
          className="tp-icon-btn tp-push"
          onClick={flipDir}
          title={`${t("editor.flipDir")} (${dir.toUpperCase()})`}
          aria-label={t("editor.flipDir")}
        >
          {dir === "rtl" ? <PilcrowLeft size={17} /> : <PilcrowRight size={17} />}
        </button>
      </div>
      <textarea
        ref={textAreaRef}
        value={text}
        onChange={(e) => {
          const value = e.target.value;
          setText(value);
          // the stats follow the typing; the text itself is never rewritten while the coach types
          if (typingTimeout.current) clearTimeout(typingTimeout.current);
          typingTimeout.current = setTimeout(() => handleParse(value), 500);
        }}
        onBlur={() => handleParse(text)}
        dir={dir}
        className="tp-text"
        placeholder={t("tp.placeholder")}
      />

      {errors.length > 0 && (
        <div className="tp-errors">
          {errors.map((error, idx) => (
            <div key={idx}>{error}</div>
          ))}
        </div>
      )}

      <div className="tp-links">
        {children}
        <button type="button" className={`tp-mini${help ? " on" : ""}`} onClick={() => setHelp((h) => !h)} aria-expanded={help}>
          {t("tp.howTo")}
        </button>
      </div>

      {help && (
        <div className="tp-help">
          <p>{t("tp.help.sections")}</p>
          <p>{t("tp.help.sets")}</p>
          <p>{t("tp.help.rest")}</p>
          <p>{t("tp.help.notes")}</p>
          <pre dir="ltr">{`WU:
400 Z1

Main set 4x
- 100 Z4 R:20
- 50 easy`}</pre>
        </div>
      )}
    </div>
  );
}
