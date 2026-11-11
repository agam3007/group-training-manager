import { Router } from "express";
import { getTenantId, query, getDoc, withTransaction } from "../db";
import { logger } from "../utils/logger";

const router = Router();

/**
 * Memberships keep history (F1.12): leaving a group sets left_at instead of deleting the row.
 * "Active" = left_at IS NULL. An athlete with no active membership works independently.
 */

const toRelation = (r: any) => ({
  id: r.id,
  athleteId: r.athlete_id,
  groupId: r.group_id,
  joinedAt: r.joined_at,
  leftAt: r.left_at,
  endReason: r.end_reason,
});

// GET relations (filter by athleteId / groupId). Active only, unless history=true.
router.get("/", async (req, res) => {
  const tenantId = await getTenantId();
  const { athleteId, groupId, history } = req.query;

  logger.info(`GET /athlete-groups with query ${JSON.stringify(req.query)}`);

  const rows = await query(
    `SELECT id, athlete_id, group_id, joined_at, left_at, end_reason
     FROM athlete_groups
     WHERE tenant_id = $1
       AND ($2::text IS NULL OR athlete_id = $2)
       AND ($3::text IS NULL OR group_id = $3)
       AND ($4::boolean OR left_at IS NULL)
     ORDER BY joined_at DESC`,
    [tenantId, athleteId ?? null, groupId ?? null, history === "true"]
  );

  res.json(rows.map(toRelation));
});

// GET athletes by group (JOIN) — current members only
router.get("/group/:groupId", async (req, res) => {
  const tenantId = await getTenantId();
  const { groupId } = req.params;

  logger.info(`GET athletes for group ${groupId}`);

  const rows = await query(
    `SELECT a.id, a.data FROM athletes a
     JOIN athlete_groups ag ON ag.athlete_id = a.id
     WHERE ag.tenant_id = $1 AND ag.group_id = $2 AND ag.left_at IS NULL`,
    [tenantId, groupId]
  );

  res.json(rows.map((r: any) => ({ ...r.data, id: r.id })));
});

// CREATE relation (join a group)
router.post("/", async (req, res) => {
  const { athleteId, groupId } = req.body;

  if (!athleteId || !groupId) {
    return res.status(400).json({ message: "athleteId and groupId are required" });
  }

  const tenantId = await getTenantId();
  const exists = await query(
    `SELECT id FROM athlete_groups WHERE tenant_id = $1 AND athlete_id = $2 AND group_id = $3 AND left_at IS NULL`,
    [tenantId, athleteId, groupId]
  );

  if (exists.length) {
    return res.status(409).json({ message: "Relation already exists" });
  }

  const id = Date.now().toString();
  const [row] = await query(
    `INSERT INTO athlete_groups (id, tenant_id, athlete_id, group_id, joined_at)
     VALUES ($1, $2, $3, $4, now())
     RETURNING id, athlete_id, group_id, joined_at, left_at, end_reason`,
    [id, tenantId, athleteId, groupId]
  );

  logger.info(`Athlete ${athleteId} added to group ${groupId}`);

  res.status(201).json(toRelation(row));
});

/**
 * Transfer: end every active membership, then (optionally) join another group.
 *   { athleteId, toGroupId: "<id>" }  → move to that group
 *   { athleteId, toGroupId: null }    → independent work (no group)
 * The old rows stay as history.
 */
router.post("/transfer", async (req, res) => {
  const { athleteId, toGroupId, reason } = req.body as { athleteId?: string; toGroupId?: string | null; reason?: string };

  if (!athleteId) return res.status(400).json({ message: "athleteId is required" });
  if (!(await getDoc("athletes", athleteId))) return res.status(404).json({ message: "Athlete not found" });
  if (toGroupId && !(await getDoc("groups", toGroupId))) return res.status(404).json({ message: "Group not found" });

  const tenantId = await getTenantId();
  const endReason = reason?.trim() || (toGroupId ? "transfer" : "independent");

  await withTransaction(async (client) => {
    // staying in the target group is not an end + start
    await client.query(
      `UPDATE athlete_groups SET left_at = now(), end_reason = $3
       WHERE tenant_id = $1 AND athlete_id = $2 AND left_at IS NULL AND ($4::text IS NULL OR group_id <> $4)`,
      [tenantId, athleteId, endReason, toGroupId ?? null]
    );
    if (toGroupId) {
      await client.query(
        `INSERT INTO athlete_groups (id, tenant_id, athlete_id, group_id, joined_at)
         SELECT $1, $2, $3, $4, now()
         WHERE NOT EXISTS (
           SELECT 1 FROM athlete_groups WHERE tenant_id = $2 AND athlete_id = $3 AND group_id = $4 AND left_at IS NULL
         )`,
        [Date.now().toString(), tenantId, athleteId, toGroupId]
      );
    }
  });

  logger.info(`Athlete ${athleteId} transferred to ${toGroupId ?? "independent"}`);

  const rows = await query(
    `SELECT id, athlete_id, group_id, joined_at, left_at, end_reason FROM athlete_groups
     WHERE tenant_id = $1 AND athlete_id = $2 ORDER BY joined_at DESC`,
    [tenantId, athleteId]
  );
  res.json(rows.map(toRelation));
});

// DELETE relation = leave the group (history kept). ?hard=true removes the row (mistaken add).
router.delete("/:id", async (req, res) => {
  const { id } = req.params;
  const tenantId = await getTenantId();

  const found = await query(`SELECT id FROM athlete_groups WHERE tenant_id = $1 AND id = $2`, [tenantId, id]);
  if (!found.length) {
    return res.status(404).json({ message: "Relation not found" });
  }

  if (req.query.hard === "true") {
    await query(`DELETE FROM athlete_groups WHERE tenant_id = $1 AND id = $2`, [tenantId, id]);
  } else {
    await query(
      `UPDATE athlete_groups SET left_at = COALESCE(left_at, now()), end_reason = COALESCE(end_reason, 'removed')
       WHERE tenant_id = $1 AND id = $2`,
      [tenantId, id]
    );
  }

  logger.info(`Relation ended: ${id}`);

  res.json({ message: "Deleted", id });
});

export default router;
