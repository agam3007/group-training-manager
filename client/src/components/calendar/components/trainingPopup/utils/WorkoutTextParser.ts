import type { EnduranceSet, TrainingType, SetType, Unit } from "@/shared/types";

export interface ParsedWorkout {
  blocks: EnduranceSet[];
  errors: string[];
}

// 🎯 הגדרנו במפורש שהערכים כאן הם מטיפוס SetType
const BLOCK_ALIASES: Record<string, SetType> = {
  wu: "warmup", warmup: "warmup",
  cd: "cooldown", cooldown: "cooldown",
  d: "drill", drill: "drill",
  main: "main", "main set": "main", set: "main",
  technique: "technique", "pre set": "technique", prep: "technique", tech: "technique",
  "warm-up": "warmup", "warm up": "warmup", "cool-down": "cooldown", "cool down": "cooldown",
  drills: "drill",
  // Hebrew
  "חימום": "warmup", "שחרור": "cooldown", "קירור": "cooldown", "עיקרי": "main", "סט עיקרי": "main",
  "חלק עיקרי": "main", "טכניקה": "technique", "תרגילים": "drill", "תרגיל": "drill",
};

// aliases that only count as a header when they are the whole line (too common as ordinary words)
const WHOLE_LINE_ONLY = new Set(["d", "set", "prep", "drill", "drills"]);
const ALIAS_KEYS = Object.keys(BLOCK_ALIASES).sort((a, b) => b.length - a.length);

interface HeaderMatch { type: SetType; repeat?: number; rest: string }

/** "Warmup", "WU:", "Main set 4x", "חימום", "WU 400m" -> section type, optional repeat count, optional content on the same line. */
function matchHeader(line: string): HeaderMatch | null {
  const l = line.trim();
  for (const key of ALIAS_KEYS) {
    if (l.length < key.length || l.slice(0, key.length).toLowerCase() !== key) continue;
    const after = l.slice(key.length);
    if (after && /^[\p{L}\p{N}_]/u.test(after)) continue; // not a whole word
    // the repeat count can come either way round: "Main set 4x" / "Main set *4" / "Main set x4"
    const only = after.match(/^\s*[:\-]?\s*(?:(\d+)\s*[xX*×]|[xX*×]\s*(\d+))?\s*:?\s*$/);
    if (only) {
      const n = only[1] ?? only[2];
      return { type: BLOCK_ALIASES[key], repeat: n ? parseInt(n, 10) : undefined, rest: "" };
    }
    if (WHOLE_LINE_ONLY.has(key)) continue;
    const content = after.replace(/^\s*[:\-]\s*/, "").trim();
    if (after.trimStart().startsWith(":") || /^\d/.test(content)) return { type: BLOCK_ALIASES[key], rest: content };
  }
  return null;
}

const HE_WORDS: [string, string][] = [
  ["מנוחה", "R:"], ["רסט", "R:"],
  ["מטרים", "m"], ["מטר", "m"], ["קילומטר", "km"], ["קמ", "km"],
  ["דקות", "min"], ["דק", "min"], ["דקה", "min"], ["שניות", "s"], ["שניה", "s"], ["שנייה", "s"],
  ["קל", "easy"], ["מהיר", "fast"], ["חזק", "hard"], ["ספרינט", "sprint"], ["איטי", "slow"], ["מקסימום", "max"],
];

/** Removes list bullets and turns Hebrew units/words and percentages into what the line parser knows. */
function normalizeLine(line: string): string {
  let l = line.trim().replace(/^(?:[-*•–]\s+)+/, "");
  // "4×25", "4✕25", "4 X 25" and "4 · 25" all mean "4 times 25"
  l = l.replace(/(\d)\s*[×✕✖⨯]\s*(?=\d)/g, "$1x");
  // a stray quote mark right before the rest ("סט, ''R:10") is not a time mark
  l = l.replace(/\s*(?:''|”|″|’’|")\s*(?=R\s*:?\s*\d)/gi, " ");
  l = l.replace(/(?<![\p{L}])(דק|שנ)['׳’]/gu, (_m, w) => (w === "דק" ? "min" : "s"));
  for (const [he, en] of HE_WORDS) l = l.replace(new RegExp(String.raw`(?<![\p{L}])${he}(?![\p{L}])`, "gu"), en);
  // time marks: 10'' = seconds, 10' = minutes
  l = l.replace(/(\d)\s*(?:''|”|″|")/g, "$1s").replace(/(\d)\s*(?:'|’|′)(?![\p{L}\d'])/gu, "$1min");
  return l.trim();
}

const EQUIPMENT_TAGS = [
  "paddles", "pullbuoy", "fins", "snorkel", 
  "band", "kickboard", "shoes", "belt", "parachute"
];

const STROKE_ALIASES: Record<string, string> = {
  freestyle: "FR", free: "FR", fr: "FR",
  backstroke: "BK", back: "BK", bk: "BK",
  breaststroke: "BR", breast: "BR", br: "BR",
  butterfly: "FLY", fly: "FLY", fl: "FLY",
  medley: "IM", im: "IM", mix: "MIX",
  // Hebrew
  "חתירה": "FR", "קרול": "FR", "חופשי": "FR", "גב": "BK", "חזה": "BR", "פרפר": "FLY", "מעורב": "IM",
};

/** Whole-word match for a list of words in any alphabet (a plain word-boundary check fails for Hebrew). */
const wordsRegex = (keys: string[]) => new RegExp(String.raw`(?<![\p{L}\d])(${keys.join("|")})(?![\p{L}\d])`, "giu");

const MOVEMENT_ALIASES: Record<string, string> = {
  run: "Run", running: "Run",
  walk: "Walk", walking: "Walk",
  jog: "Jog", jogging: "Jog"
};

// --- פונקציות עזר להמרת מידות (נרמול) ---
function normalizeMinutes(val: number, unit: string): number {
  const u = unit.toLowerCase();
  if (u === "s" || u === "sec") return val / 60;
  if (u === "h") return val * 60;
  return val;
}

function normalizeMeters(val: number, unit: string): number {
  const u = unit.toLowerCase();
  if (u === "km") return val * 1000;
  if (u === "mi") return val * 1609.34;
  return val;
}

function unnormalizeMeters(val: number, unit: string): number {
  const u = unit.toLowerCase();
  if (u === "km") return val / 1000;
  if (u === "mi") return val / 1609.34;
  return val;
}

export function parseWorkoutText(text: string, sport: TrainingType): ParsedWorkout {
  const blocks: EnduranceSet[] = [];
  const errors: string[] = [];
  
  // 🎯 הוגדר כ-SetType
  let currentBlockType: SetType = "main";

  if (!text.trim()) return { blocks, errors };

  const lines = text.split(/\n/).map((line) => line.trim());
  let currentGroupBlock: EnduranceSet | null = null;

  const makeStep = (type: SetType, extra: Partial<EnduranceSet>): EnduranceSet =>
    ({ id: `${Date.now()}-${Math.random().toString(36).substring(2, 9)}`, setType: type, reps: 1, tags: [], notes: "", ...extra }) as EnduranceSet;

  lines.forEach((rawLine, idx) => {
    if (!rawLine) {
      currentGroupBlock = null;
      return;
    }

    try {
      let line = normalizeLine(rawLine);
      if (!line) return;

      const header = matchHeader(line);
      if (header) {
        currentBlockType = header.type;
        currentGroupBlock = null;
        if (header.repeat && header.repeat > 1 && !header.rest) {
          // "Main set 4x": the lines under it are one repeated group
          const group = makeStep(header.type, { mode: "text", reps: header.repeat });
          currentGroupBlock = group;
          blocks.push(group);
        }
        if (!header.rest) return;
        line = header.rest;
      }

      const block = parseWorkoutLine(line, sport, currentBlockType);
      
      if (block) {
        const isLoneMultiplier = block.mode === "text" && !block.notes && ((block.reps && block.reps > 1) || (block.sets && block.sets > 1));

        if (isLoneMultiplier) {
          currentGroupBlock = block;
          blocks.push(block);
          return;
        }

        if (currentGroupBlock) {
          // "4*50" inside a repeated group adds 200 per round, not 50
          const lineTimes = (block.reps ?? 1) * (block.sets ?? 1);
          if (block.mode === "distance" && block.distance) {
            if (currentGroupBlock.mode !== "distance" && currentGroupBlock.mode !== "time") {
              currentGroupBlock.mode = "distance";
              currentGroupBlock.distance = 0;
              currentGroupBlock.unit = block.unit;
            }
            if (currentGroupBlock.mode === "distance") {
              const addedMeters = normalizeMeters(block.distance, block.unit || "m") * lineTimes;
              const currentMeters = normalizeMeters(currentGroupBlock.distance || 0, currentGroupBlock.unit || "m");
              currentGroupBlock.distance = unnormalizeMeters(currentMeters + addedMeters, currentGroupBlock.unit || "m");
            }
          }

          if (block.mode === "time" && block.duration) {
            if (currentGroupBlock.mode !== "time" && currentGroupBlock.mode !== "distance") {
              currentGroupBlock.mode = "time";
              currentGroupBlock.duration = 0;
              currentGroupBlock.unit = "min";
            }
            if (currentGroupBlock.mode === "time") {
              const addedMins = normalizeMinutes(block.duration, block.unit || "min") * lineTimes;
              currentGroupBlock.duration = (currentGroupBlock.duration || 0) + addedMins;
            }
          }

          currentGroupBlock.notes = currentGroupBlock.notes ? `${currentGroupBlock.notes}\n${line}` : line;
          currentGroupBlock._hasBreakdownLine = true;
          return; 
        }

        const prevBlock = blocks[blocks.length - 1];
        // a plain line right under a repeated line ("4x100m" then "100m FR") is its breakdown; two plain lines are two steps
        if (prevBlock && block.reps === 1 && ((prevBlock.reps ?? 1) > 1 || (prevBlock.sets ?? 1) > 1) && prevBlock.mode === block.mode) {
          const isMatch = block.mode === "distance" 
            ? prevBlock.distance === block.distance 
            : prevBlock.duration === block.duration;

          if (isMatch) {
            prevBlock.notes = prevBlock.notes ? `${prevBlock.notes}\n${block.notes}` : block.notes;
            if (block.stroke && !prevBlock.stroke) prevBlock.stroke = block.stroke;
            if (block.movement && !prevBlock.movement) prevBlock.movement = block.movement;
            if (block.tags && block.tags.length > 0) prevBlock.tags = [...new Set([...(prevBlock.tags || []), ...block.tags])];
            prevBlock._hasBreakdownLine = true; 
            return; 
          }
        }
        
        blocks.push(block);
      }
    } catch (error) {
      if (error instanceof Error) errors.push(`Line ${idx + 1}: ${error.message}`);
    }
  });

  return { blocks, errors };
}

// 🎯 שינוי החתימה ל-SetType
function parseWorkoutLine(line: string, _sport: TrainingType, currentBlockType: SetType): EnduranceSet | null {
  let workStr = line;
  
  // 🎯 מוגדר כ-Partial כדי שנוכל לבנות את האובייקט בהדרגה ללא שגיאות TS
  const set: Partial<EnduranceSet> = {
    id: `${Date.now()}-${Math.random().toString(36).substring(2, 9)}`,
    setType: currentBlockType,
    reps: 1,
    tags: [],
    notes: ""
  };

  const repsRegex = /^(\d+)\s*[xX*×]\s*(?:(\d+)\s*[xX*×]\s*)?/;
  const repsMatch = workStr.match(repsRegex);
  if (repsMatch) {
    const val1 = parseInt(repsMatch[1], 10);
    const val2 = repsMatch[2] ? parseInt(repsMatch[2], 10) : null;
    
    if (val2) { set.sets = val1; set.reps = val2; } 
    else { set.reps = val1; }
    workStr = workStr.replace(repsRegex, "");
  }

  const rawNote = workStr.trim();
  const hasParentheses = /[()]/.test(rawNote); 

  const restRegex = /\b(?:R\s*:?|REST\s*:?)\s*(\d+(?:\.\d+)?)\s*(MIN|M|S|SEC)?\b/gi;
  const restMatches = [...workStr.matchAll(restRegex)];
  if (restMatches.length > 0) {
    const lastRest = restMatches[restMatches.length - 1];
    const val = parseFloat(lastRest[1]);
    const unit = (lastRest[2] || "s").toLowerCase();
    set.rest = unit.startsWith("m") ? val * 60 : val;
    // also drops the dangling ", ." the rest left behind at the end of the line
    workStr = workStr.replace(restRegex, "").replace(/[,\s]+(?=\.\s*$)/, "");
  }

  const intensityRegex = /\b(Z[1-5]|V[1-5]|EASY|THRESHOLD|HARD|ALLOUT|MAX|FAST|SPRINT|SLOW)\b/gi;
  const intensityMatches = workStr.match(intensityRegex);
  if (intensityMatches) {
    set.intensity = intensityMatches[0].toUpperCase();
    workStr = workStr.replace(intensityRegex, "");
  }

  const strokeRegex = wordsRegex(Object.keys(STROKE_ALIASES));
  const strokeMatch = workStr.match(strokeRegex);
  if (strokeMatch) {
    set.stroke = STROKE_ALIASES[strokeMatch[0].toLowerCase()];
    if (/[֐-׿]/.test(strokeMatch[0])) set.strokeLabel = strokeMatch[0];
    workStr = workStr.replace(strokeRegex, "");
  }

  const movementKeys = Object.keys(MOVEMENT_ALIASES).join("|");
  const movementRegex = new RegExp(`\\b(${movementKeys})\\b`, "gi");
  const movementMatch = workStr.match(movementRegex);
  if (movementMatch) {
    set.movement = MOVEMENT_ALIASES[movementMatch[0].toLowerCase()];
    workStr = workStr.replace(movementRegex, "");
  }

  EQUIPMENT_TAGS.forEach(tag => {
    const tagRegex = new RegExp(`\\b${tag}s?\\b`, "gi");
    if (tagRegex.test(workStr)) {
      set.tags!.push(tag); // ה-! מציין ל-TS שהמערך הוגדר למעלה
      workStr = workStr.replace(tagRegex, "");
    }
  });

  const pct = workStr.match(/(\d+(?:\.\d+)?)\s*%/);
  if (pct) {
    if (!set.intensity) set.intensity = `${pct[1]}%`;
    workStr = workStr.replace(/(\d+(?:\.\d+)?)\s*%(?:\s*ftp)?/gi, "");
  }

  const metricRegex = /(?<![\p{L}\d.:])(\d+:\d+(?:\.\d+)?|\d+(?:\.\d+)?)(?:\s*(m|km|mi|min|s|sec|h)\b)?/giu;
  // a bare number after the first one is part of the description ("breathe every 2"), unless it is inside a ( ) breakdown
  const metricMatches = [...workStr.matchAll(metricRegex)].filter((m, i) => i === 0 || !!m[2] || m[1].includes(":") || hasParentheses);
  const isComposite = metricMatches.length > 1;

  if (isComposite || hasParentheses) {
    let totalDistMeters = 0;
    let totalTimeMins = 0;
    
    // 🎯 הגדרת משתני יחידות מטיפוס Unit
    let distUnit: Unit = "m";
    let timeUnit: Unit = "min";
    
    const distMetrics: {val: number, norm: number, unit: Unit}[] = [];
    const timeMetrics: {val: number, norm: number, unit: Unit}[] = [];

    metricMatches.forEach(m => {
      const valStr = m[1];
      let v = 0;
      if (valStr.includes(':')) {
        const [mins, secs] = valStr.split(':');
        v = parseInt(mins, 10) + (parseFloat(secs) / 60);
      } else {
        v = parseFloat(valStr);
      }

      // 🎯 השלכה (Casting) לטיפוס Unit
      let u = (m[2] || "").toLowerCase() as Unit;
      if (!u) u = (valStr.includes(':') ? "min" : "m") as Unit;

      if (["min", "s", "sec", "h"].includes(u)) {
        timeMetrics.push({val: v, norm: normalizeMinutes(v, u), unit: u});
      } else {
        distMetrics.push({val: v, norm: normalizeMeters(v, u), unit: u});
      }
    });

    if (distMetrics.length > 1) {
      const firstDistNorm = distMetrics[0].norm; 
      const sumRestDistNorm = distMetrics.slice(1).reduce((acc, curr) => acc + curr.norm, 0); 
      if (Math.abs(firstDistNorm - sumRestDistNorm) < 0.001) {
        totalDistMeters = firstDistNorm;
      } else {
        totalDistMeters = firstDistNorm + sumRestDistNorm;
      }
      distUnit = distMetrics[0].unit;
    } else if (distMetrics.length === 1) {
      totalDistMeters = distMetrics[0].norm;
      distUnit = distMetrics[0].unit;
    }

    if (timeMetrics.length > 1) {
      const firstTimeNorm = timeMetrics[0].norm;
      const sumRestTimeNorm = timeMetrics.slice(1).reduce((acc, curr) => acc + curr.norm, 0);
      if (Math.abs(firstTimeNorm - sumRestTimeNorm) < 0.001) {
        totalTimeMins = firstTimeNorm;
      } else {
        totalTimeMins = firstTimeNorm + sumRestTimeNorm;
      }
      timeUnit = "min"; 
    } else if (timeMetrics.length === 1) {
      totalTimeMins = timeMetrics[0].val;
      timeUnit = timeMetrics[0].unit;
    }

    if (totalDistMeters > 0) { 
      set.mode = "distance"; 
      set.distance = unnormalizeMeters(totalDistMeters, distUnit); 
      set.unit = distUnit; 
    } else if (timeMetrics.length > 1 && totalTimeMins > 0) { 
      set.mode = "time"; 
      set.duration = totalTimeMins; 
      set.unit = "min"; 
    } else if (timeMetrics.length === 1 && totalTimeMins > 0) {
      set.mode = "time"; 
      set.duration = totalTimeMins; 
      set.unit = timeUnit;
    } else { 
      set.mode = "text"; 
    }

    set.notes = rawNote;
    
    if (hasParentheses) {
      delete set.movement;
      delete set.stroke;
    }
    
  } else if (metricMatches.length === 1) {
    const m = metricMatches[0];
    const valStr = m[1];
    let v = 0;
    
    if (valStr.includes(':')) {
      const [mins, secs] = valStr.split(':');
      v = parseInt(mins, 10) + (parseFloat(secs) / 60);
    } else {
      v = parseFloat(valStr);
    }

    // 🎯 השלכה (Casting) לטיפוס Unit
    let u = (m[2] || "").toLowerCase() as Unit;
    if (!u) u = (valStr.includes(':') ? "min" : "m") as Unit;

    const isT = ["min", "s", "sec", "h"].includes(u);
    
    set.mode = isT ? "time" : "distance";
    if (isT) { set.duration = v; set.unit = u; }
    else { set.distance = v; set.unit = u; }
    
    workStr = workStr.replace(m[0], ""); 
    const leftover = workStr.replace(/^[,\-\s*()]+|[,\-\s()]+$/g, "").trim();
    if (leftover) set.notes = leftover;
  } else {
    set.mode = "text";
    const leftover = workStr.replace(/^[,\-\s*()]+|[,\-\s()]+$/g, "").trim();
    if (leftover) set.notes = leftover;
  }
  
  // 🎯 הפיכת ה-Partial לאובייקט מושלם לפני החזרה
  return set as EnduranceSet;
}

export function workoutStepsToText(steps: EnduranceSet[]): string {
  let text = "";
  let currentBlockType: string = "";

  steps.forEach((step: EnduranceSet) => {
    if (step.setType && step.setType !== currentBlockType) {
      text += `\n${step.setType.toUpperCase()}:\n`;
      currentBlockType = step.setType;
    }

    let line = "";

    if (step.sets && step.sets > 1) line += `${step.sets} * `;
    if (step.reps && step.reps > 1) line += `${step.reps} * `;

    // 🎯 השינוי החדש: נסתיר את הזמן רק אם זה בלוק של הכפלה (כמו * 4) שיש לו פירוט
    const isGroupMultiplier = (step.sets && step.sets > 1) || (step.reps && step.reps > 1);
    
    if (!step._hasBreakdownLine || !isGroupMultiplier) {
      if (step.mode === "distance" && step.distance) {
        line += `${step.distance}${step.unit || "m"}`;
      } else if (step.mode === "time" && step.duration) {
        if (step.unit === "min" && step.duration % 1 !== 0) {
          const mins = Math.floor(step.duration);
          const secs = Math.round((step.duration - mins) * 60);
          line += `${mins}:${secs.toString().padStart(2, '0')}min`;
        } else {
          line += `${step.duration}${step.unit || "min"}`;
        }
      }
    }

    if (step.stroke) line += ` ${step.strokeLabel ?? step.stroke}`;
    if (step.movement) line += ` ${step.movement}`;
    if (step.intensity) line += ` ${step.intensity}`;
    if (step.rest && step.rest > 0) line += ` R:${step.rest}s`;
    if (step.tags && step.tags.length > 0) line += ` ${step.tags.join(" ")}`;
    
    if (step.notes) {
      if (step._hasBreakdownLine || /^\d+:\d+(?:\.\d+)?|\d+(?:\.\d+)?\s*(m|km|min|sec|s)/i.test(step.notes)) {
        line += `\n${step.notes}`;
      } else {
        let cleanedNote = step.notes;
        
        if (!cleanedNote.startsWith('(')) {
          if (step.movement) {
            cleanedNote = cleanedNote.replace(new RegExp(`\\b(${Object.keys(MOVEMENT_ALIASES).join('|')})\\b`, 'gi'), '');
          }
          if (step.stroke) {
            cleanedNote = cleanedNote.replace(wordsRegex(Object.keys(STROKE_ALIASES)), '');
          }
        }
        
        cleanedNote = cleanedNote.trim();
        if (cleanedNote) {
            line += ` ${cleanedNote}`;
        }
      }
    }

    text += `${line.trim()}\n`;
  });

  return text.trim();
}