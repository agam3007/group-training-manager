/**
 * Trial of the Intervals.icu link, before the board uses it.
 *   npx tsx scripts/intervals-try.ts              → show the sample workout text only (no network)
 *   npx tsx scripts/intervals-try.ts --check      → is the key valid (prints the account id)
 *   npx tsx scripts/intervals-try.ts --send       → put the sample run on tomorrow 07:00 in her Intervals calendar
 *   npx tsx scripts/intervals-try.ts --activities → the last 14 days of activities (what the board would get)
 *   npx tsx scripts/intervals-try.ts --delete <id>
 * Needs INTERVALS_API_KEY in server/.env (never printed).
 */
import path from "path";
import dotenv from "dotenv";
dotenv.config({ path: path.resolve(__dirname, "../.env"), quiet: true });

import { intervals } from "../src/integrations/intervals/client";
import { INTERVALS_TYPE, workoutText } from "../src/integrations/intervals/workoutText";
import type { TrainingSnapshot } from "@shared/types";

const sample: TrainingSnapshot = {
  id: "try",
  title: "ניסיון GTM – ריצת אינטרוולים",
  description: "",
  type: "run",
  creationDate: new Date(),
  steps: [
    { id: "1", setType: "warmup", mode: "time", duration: 12, unit: "min", intensity: "Z2", part: { id: "p1", name: "", kind: "warmup" } },
    { id: "2", setType: "main", mode: "time", sets: 5, duration: 3, unit: "min", intensity: "Z4", rest: 90, part: { id: "p2", name: "", kind: "main" } },
    { id: "3", setType: "main", mode: "distance", distance: 1, unit: "km", intensity: "Z3", notes: "קצב מרתון", part: { id: "p2", name: "", kind: "main" } },
    { id: "4", setType: "cooldown", mode: "time", duration: 8, unit: "min", intensity: "Z1", part: { id: "p3", name: "", kind: "cooldown" } },
  ],
};

const ymd = (d: Date) => d.toISOString().slice(0, 10);

async function main() {
  const [flag, arg] = process.argv.slice(2);
  const text = workoutText(sample);
  if (!flag) {
    console.log(text);
    return;
  }
  if (flag === "--check") {
    const a = await intervals.athlete("0");
    console.log(`OK: Intervals account ${a.id}`);
  } else if (flag === "--send") {
    const t = new Date(Date.now() + 86400000);
    const ev = await intervals.createEvent("0", {
      category: "WORKOUT",
      start_date_local: `${ymd(t)}T07:00:00`,
      type: INTERVALS_TYPE[sample.type],
      name: sample.title,
      description: text,
      external_id: "gtm-try",
    });
    console.log(`created event ${ev.id} on ${ymd(t)}`);
    const back = await intervals.getEvent("0", ev.id!);
    const doc = back.workout_doc as { steps?: unknown[] } | undefined;
    console.log(`parsed into steps: ${doc?.steps?.length ?? 0}`);
    console.log(JSON.stringify(doc?.steps ?? null, null, 1).slice(0, 1500));
  } else if (flag === "--activities") {
    const list = await intervals.activities("0", ymd(new Date(Date.now() - 14 * 86400000)), ymd(new Date()));
    console.log(`${list.length} activities`);
    if (list[0]) console.log("fields:", Object.keys(list[0]).sort().join(", "));
    for (const a of list)
      console.log([a.start_date_local, a.type, a.name, a.moving_time && `${Math.round(a.moving_time / 60)}min`, a.distance && `${(a.distance / 1000).toFixed(1)}km`, a.average_heartrate && `HR ${a.average_heartrate}`, a.icu_training_load && `load ${a.icu_training_load}`, a.icu_rpe && `RPE ${a.icu_rpe}`, a.source, a.paired_event_id && `paired ${a.paired_event_id}`].filter(Boolean).join(" | "));
  } else if (flag === "--delete" && arg) {
    await intervals.deleteEvent("0", Number(arg));
    console.log(`deleted ${arg}`);
  } else {
    console.log("unknown option");
  }
}

main().catch((e) => {
  console.error(e.message ?? e);
  process.exit(1);
});
