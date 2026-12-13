// TEMPORARY harness (deleted right after)
import { createRoot } from "react-dom/client";
import "../styles/globals.css";
import { LanguageProvider } from "../i18n/LanguageContext";
import TrainingPopup from "../components/calendar/components/trainingPopup/TrainingPopup";
const training: any = { id: "h", title: "טכניקה", description: "", type: "swim", steps: [], notes: "", goal: "קו גוף", skills: "נשימה כל 2\nסופרמן\nיד נוגעת ביד", creationDate: new Date() };
createRoot(document.getElementById("root")!).render(<LanguageProvider><TrainingPopup training={training} mode="libraryNew" onClose={() => {}} onSave={() => {}} /></LanguageProvider>);
const count = () => document.querySelectorAll(".tp-list li").length;
const key = (el: Element, k: string) => el.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true }));
setTimeout(() => {
  const log: string[] = [`start=${count()}`];
  const last = document.querySelectorAll(".tp-list input")[2] as HTMLInputElement;
  last.focus(); key(last, "Enter");
  setTimeout(() => {
    log.push(`afterEnter=${count()} focusedIndex=${[...document.querySelectorAll(".tp-list input")].indexOf(document.activeElement as any)}`);
    key(document.activeElement!, "Backspace");
    setTimeout(() => {
      log.push(`afterBackspace=${count()}`);
      document.getElementById("out")!.textContent = "RESULT " + log.join(" ");
    }, 200);
  }, 200);
}, 1200);
