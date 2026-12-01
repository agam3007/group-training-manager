import { useState, useRef, useEffect } from "react";
import type { WorkoutStep, TrainingType } from "@/shared/types";
import { parseWorkoutText, workoutStepsToText } from "../../utils/"; // Update path as needed
import { useLang } from "@/i18n/LanguageContext";
import "./WorkoutTextEditor.css";

const DIR_KEY = "gtm_editor_dir";

interface Props {
  steps: WorkoutStep[];
  setSteps: React.Dispatch<React.SetStateAction<WorkoutStep[]>>;
  sport: TrainingType;
}

export default function WorkoutTextEditor({ steps, setSteps, sport }: Props) {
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
      const { blocks, errors: parseErrors } = parseWorkoutText(value, sport);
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
    <div className="workout-text-editor">
      <div className="editor-header">
        <h4>Workout Text</h4>
        <button type="button" className="editor-dir-btn" onClick={flipDir} title={t("editor.flipDir")} aria-label={t("editor.flipDir")}>
          {dir === "rtl" ? "RTL ⇄ LTR" : "LTR ⇄ RTL"}
        </button>
      </div>

      <div className="editor-input-container">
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
          className="editor-textarea"
          placeholder="WU:\n10*100m Z2 R:30\n\nMAIN:\n3*5*100m Z4 R:15 paddles (fast turns)"
        />
      </div>

      {errors.length > 0 && (
        <div className="error-box">
          <div className="error-title">⚠️ Parsing Issues:</div>
          {errors.map((error, idx) => (
            <div key={idx} className="error-item">{error}</div>
          ))}
        </div>
      )}

      <div className="editor-tips">
        <details>
          <summary>📝 Format Help</summary>
          <div className="tips-content">
            <p><strong>Sections:</strong> WU / Warmup, Main set, Technique, Drill, CD / Cooldown (or חימום, עיקרי, טכניקה, שחרור). Lines can start with “- ”. A header like <code>Main set 4x</code> repeats the lines under it.</p>
            <p><strong>Sets & Reps:</strong> <code>10*100m</code> or <code>3*5*100m</code></p>
            <p><strong>Zones & Rest:</strong> Z1-Z5, R:30s, R:2min</p>
            <p><strong>Equipment:</strong> Add words like <code>paddles</code>, <code>fins</code>, <code>pullbuoy</code> anywhere.</p>
            <p><strong>Notes:</strong> Any extra text is saved as a note automatically.</p>
            <p className="example">
              Example:<br/>
              <code>WU:</code><br/>
              <code>400m Z1</code><br/>
              <code>MAIN:</code><br/>
              <code>3 * 5 * 100m Z4 R:15 paddles (focus on breathing)</code>
            </p>
          </div>
        </details>
      </div>
    </div>
  );
}