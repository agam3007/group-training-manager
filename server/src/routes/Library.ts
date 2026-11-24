import { Router } from "express";
import { getStats, getUses } from "../services/libraryService";

const router = Router();

// GET /library/stats - uses, average rating and the "successful" tag of every used workout
router.get("/stats", async (_req, res) => res.json(await getStats()));

// GET /library/:trainingId/uses - past uses of one workout with the coach's feedback
router.get("/:trainingId/uses", async (req, res) => res.json(await getUses(String(req.params.trainingId))));

export default router;
