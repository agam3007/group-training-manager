/**
 * Idempotent schema patches applied on server start.
 * Mirrors db/schema.sql so existing databases pick up changes without a full migrate
 * (npm run migrate also re-imports data and must not be run against a live database).
 */
import { pool } from "./index";
import { logger } from "../utils/logger";

const PATCHES = [
  // F1.12 — membership history: leaving a group ends the membership instead of deleting the row
  `ALTER TABLE athlete_groups ADD COLUMN IF NOT EXISTS joined_at timestamptz`,
  `UPDATE athlete_groups SET joined_at = created_at WHERE joined_at IS NULL`,
  `ALTER TABLE athlete_groups ALTER COLUMN joined_at SET DEFAULT now()`,
  `ALTER TABLE athlete_groups ADD COLUMN IF NOT EXISTS left_at timestamptz`,
  `ALTER TABLE athlete_groups ADD COLUMN IF NOT EXISTS end_reason text`,
  // an athlete may rejoin a group later: uniqueness only applies to ACTIVE memberships
  `DROP INDEX IF EXISTS uq_athlete_group`,
  `CREATE UNIQUE INDEX IF NOT EXISTS uq_athlete_group_active ON athlete_groups(athlete_id, group_id) WHERE left_at IS NULL`,
];

export async function ensureSchema(): Promise<void> {
  try {
    for (const sql of PATCHES) await pool.query(sql);
    logger.info("Schema patches applied");
  } catch (err) {
    logger.error("Failed to apply schema patches: " + err);
  }
}
