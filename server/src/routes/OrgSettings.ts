import { Router } from "express";
import { listDocs, getDoc, upsertDoc, deleteDoc } from "../db";
import { logger } from "../utils/logger";
import { transition, takeSnapshot } from "../services/seasonService";

/**
 * Organisation settings: seasons, branches, test catalog, external professionals (docs in their own tables),
 * and the load method (one document in app_settings). Same shape for each list: GET / POST / PUT :id / DELETE :id.
 */
const router = Router();
const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");
const date = (v: unknown) => (/^\d{4}-\d{2}-\d{2}$/.test(String(v)) ? String(v) : "");

type Clean = (b: any, existing?: any) => { doc?: any; error?: string };

function crud(path: string, table: string, clean: Clean, after?: (doc: any, existing: any) => Promise<void>) {
  router.get(`/${path}`, async (_req, res) => {
    const docs = await listDocs(table);
    res.json(docs.sort((a: any, b: any) => String(a.createdAt).localeCompare(String(b.createdAt))));
  });
  router.post(`/${path}`, async (req, res) => {
    const { doc, error } = clean(req.body ?? {});
    if (error) return res.status(400).json({ message: error });
    const full = { ...doc, id: crypto.randomUUID(), createdAt: new Date().toISOString() };
    await upsertDoc(table, full.id, full);
    if (after) await after(full, null);
    logger.info(`${table} created: ${full.id}`);
    res.status(201).json(full);
  });
  router.put(`/${path}/:id`, async (req, res) => {
    const id = String(req.params.id);
    const existing = await getDoc(table, id);
    if (!existing) return res.status(404).json({ message: "Not found", error: { code: "NOT_FOUND" } });
    const { doc, error } = clean(req.body ?? {}, existing);
    if (error) return res.status(400).json({ message: error });
    const full = { ...existing, ...doc, id };
    await upsertDoc(table, id, full);
    if (after) await after(full, existing);
    res.json(full);
  });
  router.delete(`/${path}/:id`, async (req, res) => {
    await deleteDoc(table, String(req.params.id));
    res.json({ message: "Deleted" });
  });
}

// ---- seasons: one active at a time ----
crud(
  "seasons",
  "seasons",
  (b) => {
    const name = str(b.name);
    const startDate = date(b.startDate);
    const endDate = date(b.endDate);
    if (!name || !startDate || !endDate) return { error: "name, startDate and endDate (YYYY-MM-DD) are required" };
    if (endDate < startDate) return { error: "endDate must not be before startDate" };
    return { doc: { name, startDate, endDate, status: b.status === "archived" ? "archived" : "active" } };
  },
  async (doc) => {
    if (doc.status !== "active") return;
    for (const s of (await listDocs("seasons")) as any[]) {
      if (s.id !== doc.id && s.status === "active") await upsertDoc("seasons", s.id, { ...s, status: "archived", snapshot: await takeSnapshot() });
    }
  }
);

// POST /org-settings/seasons/transition { name, startDate, endDate, programIds[] }
// close the active season (with a snapshot), open the next one, copy the chosen season plans into it
router.post("/seasons/transition", async (req, res) => {
  const b = req.body ?? {};
  const name = str(b.name);
  const startDate = date(b.startDate);
  const endDate = date(b.endDate);
  if (!name || !startDate || !endDate || endDate < startDate) return res.status(400).json({ message: "name, startDate and endDate (end not before start) are required" });
  const programIds = Array.isArray(b.programIds) ? b.programIds.map(String) : [];
  const result = await transition({ name, startDate, endDate, programIds });
  logger.info(`Season transition to ${name}: ${result.copiedPrograms} plans copied`);
  res.status(201).json(result);
});

// ---- branches ----
crud("branches", "branches", (b) => {
  const name = str(b.name);
  if (!name) return { error: "name is required" };
  return { doc: { name, manager: str(b.manager) || undefined, facilities: str(b.facilities) || undefined } };
});

// ---- facilities: pools with lanes ----
crud("facilities", "facilities", (b) => {
  const name = str(b.name);
  if (!name) return { error: "name is required" };
  const kind = b.kind === "other" ? "other" : "pool";
  const laneCount = Math.round(Number(b.laneCount));
  const length = Math.round(Number(b.length));
  return {
    doc: {
      name,
      kind,
      length: kind === "pool" && length > 0 ? length : undefined,
      laneCount: laneCount > 0 && laneCount <= 60 ? laneCount : undefined,
    },
  };
});

// ---- custom gym exercises: added to the exercise catalog of the strength editor ----
const MUSCLES = ["chest", "shoulders", "triceps", "biceps", "forearms", "lats", "middle back", "traps", "lower back", "abdominals", "glutes", "quadriceps", "hamstrings", "calves", "adductors", "abductors", "neck"];
const muscles = (v: unknown) => (Array.isArray(v) ? [...new Set(v.filter((m) => MUSCLES.includes(m)))] : []);
crud("exercises", "custom_exercises", (b, existing) => {
  const name = str(b.name ?? existing?.name);
  const primary = muscles(b.primary ?? existing?.primary);
  if (!name) return { error: "name is required" };
  if (!primary.length) return { error: "at least one primary muscle is required" };
  return {
    doc: {
      name,
      equipment: str(b.equipment ?? existing?.equipment) || "other",
      primary,
      secondary: muscles(b.secondary ?? existing?.secondary).filter((m) => !primary.includes(m)),
      timed: !!(b.timed ?? existing?.timed),
      custom: true,
    },
  };
});

// ---- test catalog: a new version archives the previous one ----
crud(
  "test-catalog",
  "test_catalog",
  (b, existing) => {
    const name = str(b.name);
    const sport = str(b.sport);
    if (!name || !sport) return { error: "sport and name are required" };
    return {
      doc: {
        sport,
        name,
        version: existing?.version ?? Math.max(1, Number(b.version) || 1),
        status: b.status === "archived" ? "archived" : "active",
        zones: str(b.zones) || undefined,
      },
    };
  },
  async (doc, existing) => {
    if (existing || doc.status !== "active") return;
    for (const t of (await listDocs("test_catalog")) as any[]) {
      if (t.id !== doc.id && t.sport === doc.sport && t.name === doc.name && t.status === "active") {
        await upsertDoc("test_catalog", t.id, { ...t, status: "archived" });
      }
    }
  }
);

// ---- external professionals ----
crud("professionals", "professionals", (b) => {
  const name = str(b.name);
  const profession = str(b.profession);
  if (!name || !profession) return { error: "name and profession are required" };
  return {
    doc: {
      name,
      profession,
      specialty: str(b.specialty) || undefined,
      athleteIds: Array.isArray(b.athleteIds) ? b.athleteIds.map(String) : [],
    },
  };
});

// ---- load method (org setting) ----
router.get("/load", async (_req, res) => {
  const d: any = await getDoc("app_settings", "load-method");
  res.json({ method: d?.method ?? "srpe" }); // minutes x RPE unless the organisation chose otherwise
});
router.put("/load", async (req, res) => {
  const method = str(req.body?.method);
  if (!method) return res.status(400).json({ message: "method is required" });
  await upsertDoc("app_settings", "load-method", { id: "load-method", method });
  res.json({ method });
});

export default router;
