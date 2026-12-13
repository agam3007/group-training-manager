import { Spinner } from "@/components/shared/Spinner";
import { useEffect, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import ProgramCalendarView from "./ProgramCalendarView";
import { getPrograms } from "@/api/program";
import { getGoals } from "@/api/goals";
import type { GoalEvent } from "@/shared/types";
import type { MacroEvent, Program } from "@/shared/types/periodization";

const MACRO_TYPE = (g: GoalEvent): MacroEvent["type"] | null =>
  g.kind === "race" ? (`${g.priority ?? "B"}-Race` as MacroEvent["type"]) : g.kind === "test" ? "Test" : g.kind === "camp" ? "Training Camp" : null;

/** Goal events of the plan's owner that are not already a macro event of this program (read-only anchors). */
async function withGoalAnchors(program: Program): Promise<Program> {
  const from = (program.startDate ?? "").slice(0, 10);
  const to = (program.endDate ?? "").slice(0, 10);
  if (!from || !to || !program.assigneeId) return program;
  try {
    const goals = await getGoals(from, to, { ownerType: program.assigneeType === "Group" ? "group" : "athlete", ownerId: program.assigneeId });
    const known = new Set((program.macroEvents ?? []).map((e) => `macro-${e.id}`));
    const extra = goals
      .filter((g) => !known.has(g.id))
      .flatMap((g) => {
        const type = MACRO_TYPE(g);
        return type ? [{ id: g.id, type, name: g.title, date: g.date, endDate: g.endDate, location: g.location, notes: g.notes } as MacroEvent] : [];
      });
    return extra.length ? { ...program, macroEvents: [...(program.macroEvents ?? []), ...extra] } : program;
  } catch {
    return program; // anchors are optional
  }
}

export default function ProgramCalendarPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const programId = (location.state as { programId?: string } | null)?.programId;
  const [program, setProgram] = useState<Program | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    async function loadProgram() {
      try {
        const programs = await getPrograms();
        const selectedProgram = programId
          ? programs.find((prog) => prog.id === programId)
          : programs[0];

        if (selectedProgram) {
          setProgram(await withGoalAnchors(selectedProgram));
        } else if (programs.length > 0) {
          setProgram(await withGoalAnchors(programs[0]));
        } else {
          setError("No programs found");
        }
      } catch (err) {
        setError("Failed to load program");
        console.error(err);
      } finally {
        setLoading(false);
      }
    }
    loadProgram();
  }, []);

  if (loading) {
    return <Spinner />;
  }

  if (error || !program) {
    return <div style={{ padding: "20px", color: "red" }}>{error || "No program available"}</div>;
  }

  return (
    <div>
      <ProgramCalendarView program={program} onClose={() => navigate('/training-plans')} />
    </div>
  );
}
