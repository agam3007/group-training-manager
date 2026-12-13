import { createRoot } from "react-dom/client";
import "./styles/globals.css";
import { LanguageProvider } from "./i18n/LanguageContext";
import Board from "./pages/Board/Board";
const at = (d0: number, h: number) => { const d = new Date(); d.setHours(0,0,0,0); d.setDate(d.getDate() - d.getDay() + d0); d.setHours(h); return d.toISOString(); };
const base = (id: string, d: number, h1: number, h2: number, x: any = {}) => ({ id, groupId: "g1", groupName: "דגיגונים", groupColor: "#2563EB", sport: "swim", startTime: at(d, h1), endTime: at(d, h2), status: "regular", staff: [], adaptations: [], ...x });
const all = [base("s1", 0, 17, 18, { adaptations: [{ athleteId: "a1", athleteName: "נועה", mode: "adapted", scale: 80, note: "כתף" }] }), base("s2", 3, 17, 18)];
const athleteView = [base("s1", 0, 17, 18, { adaptations: all[0].adaptations, myPlan: { mode: "adapted", scale: 80 } }), base("s2", 3, 17, 18),
  { id: "extra-p", groupId: "", groupName: "נועה", personal: true, athleteId: "a1", athleteName: "נועה", startTime: at(1, 7), endTime: at(1, 8), status: "extra", staff: [], adaptations: [] }];
const log: string[] = [];
const realFetch = window.fetch;
window.fetch = (async (url: any, init?: any) => {
  const u = String(url); const json = (b: any) => new Response(JSON.stringify(b), { status: 200, headers: { "Content-Type": "application/json" } });
  if (init?.method) { log.push(`${init.method} ${decodeURIComponent(u.split("3001")[1] ?? u)} ${String(init.body ?? "").slice(0, 100)}`); return json({ id: "extra-new" }); }
  if (u.includes("/sessions/range")) return json(u.includes("athleteId=a1") ? athleteView : all);
  if (u.includes("/athlete-groups/group")) return json([{ id: "a1" }, { id: "a2" }]);
  if (u.includes("/athlete-groups")) return json([]);
  if (u.includes("/athletes")) return json([{ id: "a1", name: "נועה" }, { id: "a2", name: "עומר" }]);
  if (u.includes("/groups")) return json([{ id: "g1", name: "דגיגונים", sport: "swim" }]);
  if (u.includes("/staff")) return json([]);
  if (u.includes("/trainings")) return json([]);
  if (u.includes("/folders")) return json([]);
  return realFetch(url, init);
}) as any;
createRoot(document.getElementById("root")!).render(<LanguageProvider><div className="app-layout"><div className="app-main"><div className="app-content"><Board /></div></div></div></LanguageProvider>);
const out = (s: string) => { document.getElementById("out")!.textContent += s + "\n"; };
const mode = location.hash.slice(1);
const typeInto = (el: HTMLInputElement, v: string) => { const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!; set.call(el, v); el.dispatchEvent(new Event("input", { bubbles: true })); };
setTimeout(() => {
  if (mode === "dialog") { (document.querySelectorAll<HTMLElement>(".bd-ev")[0]).click(); }
  if (mode === "form") { (document.querySelectorAll<HTMLElement>(".bd-ev")[0]).click(); setTimeout(() => (document.querySelectorAll(".bd-adapt-head .bd-link")[0] as HTMLElement).click(), 300); }
  if (mode === "athlete") {
    (document.querySelector(".bd-filter-btn") as HTMLElement).click();
    setTimeout(() => typeInto(document.querySelector<HTMLInputElement>(".bd-popover input")!, "נועה"), 200);
    setTimeout(() => document.body.dispatchEvent(new MouseEvent("mousedown", { bubbles: true })), 500);
  }
  if (mode === "logic") {
    (document.querySelector(".bd-filter-btn") as HTMLElement).click();
    setTimeout(() => typeInto(document.querySelector<HTMLInputElement>(".bd-popover input")!, "נועה"), 200);
    setTimeout(() => {
      document.body.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
      out("ATHLETE VIEW cards: " + [...document.querySelectorAll(".bd-ev")].map((c) => c.className.includes("personal") ? "PERSONAL" : (c.querySelector(".bd-tag-accent")?.textContent ?? "plain")).join(","));
      // click an empty slot -> dialog default target should be the athlete
      const col = document.querySelectorAll<HTMLElement>(".bd-col")[2]; const r = col.getBoundingClientRect();
      col.dispatchEvent(new MouseEvent("click", { bubbles: true, clientX: r.left + 10, clientY: r.top + 10 * 56 + 3 }));
      setTimeout(() => {
        out("EXTRA DIALOG target: " + document.querySelector<HTMLSelectElement>(".bd-dialog select")?.value);
        (document.querySelector(".bd-btn-primary") as HTMLElement).click();
        setTimeout(() => { out("CALLS: " + log.join(" | ")); }, 300);
      }, 200);
    }, 700);
  }
}, 900);
