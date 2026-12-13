// TEMPORARY visual harness for the workout editor (deleted after the screenshot check)
import { createRoot } from "react-dom/client";
import "../styles/globals.css";
import { LanguageProvider } from "../i18n/LanguageContext";
import TrainingPopup from "../components/calendar/components/trainingPopup/TrainingPopup";
import { parseWorkoutText } from "../components/calendar/components/trainingPopup/utils";

const q = new URLSearchParams(location.search);
const steps = q.get("empty") ? [] : parseWorkoutText("TECHNIQUE:\n2 דק הסבר\n3 דק רגליים ליד הקיר\n4*25 רגליים עם גלשן R:10''\n4*25 1/6 עם גלשן/נודל קצר R:10'' Z2\n4*25 חתירה חץ R:10'' Z3 דגש על יד נוגעת ביד", "swim").blocks;
const training: any = {
  id: "h1", title: q.get("empty") ? "" : "טכניקה — חתירה ונשימה", description: "", type: "swim", steps, notes: "",
  goal: q.get("empty") ? "" : "הכרת נשימה צידית וקו גוף בחתירה", skills: q.get("empty") ? "" : "נשימה כל 2, סופרמן, יד נוגעת ביד", creationDate: new Date(),
};
const block = q.get("block");
createRoot(document.getElementById("root")!).render(
  <LanguageProvider>
    <TrainingPopup
      training={training}
      mode={(q.get("mode") as any) || "libraryNew"}
      onClose={() => {}}
      onSave={() => {}}
      onSaveAsBlock={() => {}}
      onSaveAsNew={() => {}}
      onUpdateExisting={() => {}}
      blockKind={block ? "technique" : undefined}
      onBlockKindChange={block ? () => {} : undefined}
    />
  </LanguageProvider>
);
