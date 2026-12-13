import { Router } from "express";
import { listDocs, getDoc, upsertDoc, deleteDoc, withTransaction, getTenantId } from "../db";
import { logger } from "../utils/logger";

const router = Router();

// GET all folders
router.get("/", async (_req, res) => {
  logger.info("GET /folders");
  res.json(await listDocs("folders"));
});

// GET folder by ID
router.get("/:id", async (req, res) => {
  const { id } = req.params;
  logger.info(`GET /folders/${id}`);

  const folder = await getDoc("folders", id);

  if (!folder) {
    return res.status(404).json({ message: "Folder not found" });
  }

  res.json(folder);
});

/**
 * Checks a folder can sit under `parentId`: it exists, has the same scope, and (when moving an existing
 * folder) is not the folder itself or one of its descendants. Returns an error message, or null when fine.
 */
async function parentProblem(parentId: string, scope: string | undefined, movingId?: string): Promise<string | null> {
  const folders = (await listDocs("folders")) as any[];
  const byId = new Map(folders.map((f) => [f.id, f]));
  const parent = byId.get(parentId);
  if (!parent) return "Parent folder not found";
  if ((parent.scope ?? "") !== (scope ?? "")) return "Parent folder is in another library";
  for (let cur: any = parent, hops = 0; cur && hops < 100; cur = cur.parentId ? byId.get(cur.parentId) : null, hops++) {
    if (movingId && cur.id === movingId) return "A folder cannot be moved into itself";
  }
  return null;
}

// CREATE folder
router.post("/", async (req, res) => {
  const scope = req.body.scope === "blocks" ? "blocks" : undefined;
  const parentId = typeof req.body.parentId === "string" && req.body.parentId ? req.body.parentId : undefined;
  if (parentId) {
    const problem = await parentProblem(parentId, scope);
    if (problem) return res.status(400).json({ message: problem });
  }

  const newFolder = {
    id: Date.now().toString(),
    name: req.body.name,
    ...(scope ? { scope } : {}),
    ...(parentId ? { parentId } : {}),
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  await upsertDoc("folders", newFolder.id, newFolder);

  logger.info(`Created folder ${newFolder.id} with name "${newFolder.name}"`);

  res.status(201).json(newFolder);
});

// UPDATE folder
router.put("/:id", async (req, res) => {
  const { id } = req.params;

  const existing = await getDoc("folders", id);

  if (!existing) {
    return res.status(404).json({ message: "Folder not found" });
  }

  // the scope never changes; parentId "" / null moves the folder to the top level
  const { scope: _scope, ...changes } = req.body;
  const updatedFolder: any = { ...existing, ...changes, id, updatedAt: new Date() };
  if (!updatedFolder.parentId) delete updatedFolder.parentId;
  else if (updatedFolder.parentId !== (existing as any).parentId) {
    const problem = await parentProblem(updatedFolder.parentId, (existing as any).scope, id);
    if (problem) return res.status(400).json({ message: problem });
  }

  await upsertDoc("folders", id, updatedFolder);

  logger.info(`Updated folder ${id}`);

  res.json(updatedFolder);
});

// DELETE folder — also removes the folder reference from trainings (data + column, FK handles the column)
router.delete("/:id", async (req, res) => {
  const { id } = req.params;

  const deleted = await getDoc("folders", id);

  if (!deleted) {
    return res.status(404).json({ message: "Folder not found" });
  }

  // subfolders move up one level instead of disappearing with it
  const above = (deleted as any).parentId as string | undefined;
  for (const child of ((await listDocs("folders")) as any[]).filter((f) => f.parentId === id)) {
    const { parentId: _p, ...rest } = child;
    await upsertDoc("folders", child.id, { ...rest, ...(above ? { parentId: above } : {}), updatedAt: new Date() });
  }

  const tenantId = await getTenantId();
  await withTransaction(async (client) => {
    await client.query(
      `UPDATE trainings SET data = data - 'folderId', folder_id = NULL, updated_at = now() WHERE folder_id = $1 AND tenant_id = $2`,
      [id, tenantId]
    );
    await client.query(
      `UPDATE workout_blocks SET data = data - 'folderId', updated_at = now() WHERE data->>'folderId' = $1 AND tenant_id = $2`,
      [id, tenantId]
    );
    await client.query(`DELETE FROM folders WHERE id = $1 AND tenant_id = $2`, [id, tenantId]);
  });

  logger.info(`Deleted folder ${id}`);

  res.json({ message: "Folder deleted", folder: deleted });
});

export default router;