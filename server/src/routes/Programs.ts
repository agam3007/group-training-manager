import express from "express";
import type { Program } from "@shared/types/periodization";
import { listDocs, getDoc, upsertDoc, deleteDoc } from "../db";
import { getWeekContexts, getWeekMarks, syncProgramGoals, withAssigneeId } from "../services/programService";

const router = express.Router();

// GET all programs
router.get("/", async (_req, res) => {
  try {
    const programs = await listDocs("programs");
    res.json(await Promise.all(programs.map((p: any) => withAssigneeId(p)))); // adds the owner id for old programs (read only)
  } catch (error) {
    res.status(500).json({ error: "Failed to fetch programs" });
  }
});

// GET /programs/context?ownerType=group|athlete&ownerId=&date=YYYY-MM-DD — what the plan says about that week
router.get("/context", async (req, res) => {
  const { ownerType, ownerId, date } = req.query;
  if ((ownerType !== "group" && ownerType !== "athlete") || !ownerId || !/^\d{4}-\d{2}-\d{2}$/.test(String(date))) {
    return res.status(400).json({ error: "ownerType, ownerId and date (YYYY-MM-DD) are required" });
  }
  const [y, m, d] = String(date).split("-").map(Number);
  try {
    res.json(await getWeekContexts(ownerType, String(ownerId), new Date(y, m - 1, d)));
  } catch (error) {
    res.status(500).json({ error: "Failed to load program context" });
  }
});

// GET /programs/weeks?ownerType=group|athlete&ownerId=&from=YYYY-MM-DD&to=YYYY-MM-DD — phase + deload per week (weeks view)
router.get("/weeks", async (req, res) => {
  const { ownerType, ownerId, from, to } = req.query;
  const day = /^\d{4}-\d{2}-\d{2}$/;
  if ((ownerType !== "group" && ownerType !== "athlete") || !ownerId || !day.test(String(from)) || !day.test(String(to))) {
    return res.status(400).json({ error: "ownerType, ownerId, from and to (YYYY-MM-DD) are required" });
  }
  const parse = (s: string) => {
    const [y, m, d] = s.split("-").map(Number);
    return new Date(y, m - 1, d);
  };
  try {
    res.json(await getWeekMarks(ownerType, String(ownerId), parse(String(from)), parse(String(to))));
  } catch (error) {
    res.status(500).json({ error: "Failed to load program weeks" });
  }
});

// GET a single program by ID
router.get("/:id", async (req, res) => {
  try {
    const program = await getDoc("programs", req.params.id);
    if (!program) {
      res.status(404).json({ error: "Program not found" });
      return;
    }
    res.json(await withAssigneeId(program));
  } catch (error) {
    res.status(500).json({ error: "Failed to fetch program" });
  }
});

// POST create a new program
router.post("/", async (req, res) => {
  try {
    const newProgram: Program = await withAssigneeId({
      id: Date.now().toString(),
      ...req.body,
      createdAt: new Date().toISOString(),
    });
    await upsertDoc("programs", newProgram.id, newProgram);
    await syncProgramGoals(newProgram); // macro events become goal events too
    res.status(201).json(newProgram);
  } catch (error) {
    res.status(500).json({ error: "Failed to create program" });
  }
});

// PUT update a program
router.put("/:id", async (req, res) => {
  try {
    const existing = await getDoc("programs", req.params.id);
    if (!existing) {
      res.status(404).json({ error: "Program not found" });
      return;
    }
    const updated = await withAssigneeId({ ...existing, ...req.body });
    await upsertDoc("programs", req.params.id, updated);
    await syncProgramGoals(updated);
    res.json(updated);
  } catch (error) {
    res.status(500).json({ error: "Failed to update program" });
  }
});

// DELETE a program (meso blocks / planned weeks / scheduled workouts cascade via FK)
router.delete("/:id", async (req, res) => {
  try {
    const existing = await getDoc("programs", req.params.id);
    if (!existing) {
      res.status(404).json({ error: "Program not found" });
      return;
    }
    await deleteDoc("programs", req.params.id);
    res.json({ message: "Program deleted" });
  } catch (error) {
    res.status(500).json({ error: "Failed to delete program" });
  }
});

export default router;