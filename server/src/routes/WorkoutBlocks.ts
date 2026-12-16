import { Router } from "express";
import { randomUUID } from "crypto";
import { listDocs, getDoc, upsertDoc, deleteDoc } from "../db";
import { logger } from "../utils/logger";
import { renameBlockInUpcomingSessions } from "../services/blockRenameService";

const router = Router();
const KINDS = ["warmup", "technique", "main", "cooldown", "other"];

function clean(body: any, id: string, createdAt?: string) {
  return {
    id,
    name: String(body.name ?? "").trim() || "Block",
    kind: KINDS.includes(body.kind) ? body.kind : "other",
    sport: ["swim", "run", "bike", "gym"].includes(body.sport) ? body.sport : "swim",
    steps: Array.isArray(body.steps) ? body.steps : [],
    notes: body.notes ?? "",
    goal: body.goal ?? "",
    skills: body.skills ?? "",
    emphasis: body.emphasis ?? "",
    successCriteria: body.successCriteria ?? "",
    levels: Array.isArray(body.levels) ? body.levels.filter((l: any) => ["beginner", "intermediate", "advanced", "competitive"].includes(l)) : [],
    audience: body.audience ?? "",
    duration: Number(body.duration) > 0 ? Number(body.duration) : undefined,
    folderId: typeof body.folderId === "string" && body.folderId ? body.folderId : undefined,
    createdAt: createdAt ?? new Date().toISOString(),
  };
}

router.get("/", async (_req, res) => {
  const all = await listDocs("workout_blocks");
  res.json(all.sort((a, b) => String(a.name).localeCompare(String(b.name))));
});

router.post("/", async (req, res) => {
  const block = clean(req.body, randomUUID());
  await upsertDoc("workout_blocks", block.id, block);
  logger.info(`Created workout block ${block.id}`);
  res.status(201).json(block);
});

router.put("/:id", async (req, res) => {
  const existing = await getDoc("workout_blocks", req.params.id);
  if (!existing) return res.status(404).json({ message: "Block not found" });
  const block = clean({ ...existing, ...req.body }, req.params.id, existing.createdAt);
  await upsertDoc("workout_blocks", block.id, block);
  // a new name reaches the block's copies in sessions that have not ended yet
  if (block.name !== existing.name) {
    const n = await renameBlockInUpcomingSessions(block.id, block.name);
    if (n) logger.info(`Block ${block.id} renamed in ${n} upcoming session(s)`);
  }
  res.json(block);
});

router.delete("/:id", async (req, res) => {
  const existing = await getDoc("workout_blocks", req.params.id);
  if (!existing) return res.status(404).json({ message: "Block not found" });
  await deleteDoc("workout_blocks", req.params.id);
  res.json({ message: "Block deleted" });
});

export default router;
