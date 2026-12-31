/**
 * Idempotent schema patches applied on server start.
 * Mirrors db/schema.sql so existing databases pick up changes without a full migrate
 * (npm run migrate also re-imports data and must not be run against a live database).
 */
import fs from "fs";
import path from "path";
import { pool } from "./index";
import { logger } from "../utils/logger";

const PATCHES = [
  // doc 18 / SES-3 — attendance statuses: ATTENDED | LATE | MISSED | EXCUSED (reason lives in data)
  `ALTER TABLE attendances DROP CONSTRAINT IF EXISTS attendances_status_check`,
  `ALTER TABLE attendances ADD CONSTRAINT attendances_status_check CHECK (status IN ('ATTENDED', 'LATE', 'MISSED', 'EXCUSED'))`,
  // F1.12 — membership history: leaving a group ends the membership instead of deleting the row
  `ALTER TABLE athlete_groups ADD COLUMN IF NOT EXISTS joined_at timestamptz`,
  `UPDATE athlete_groups SET joined_at = created_at WHERE joined_at IS NULL`,
  `ALTER TABLE athlete_groups ALTER COLUMN joined_at SET DEFAULT now()`,
  `ALTER TABLE athlete_groups ADD COLUMN IF NOT EXISTS left_at timestamptz`,
  `ALTER TABLE athlete_groups ADD COLUMN IF NOT EXISTS end_reason text`,
  // an athlete may rejoin a group later: uniqueness only applies to ACTIVE memberships
  `DROP INDEX IF EXISTS uq_athlete_group`,
  `CREATE UNIQUE INDEX IF NOT EXISTS uq_athlete_group_active ON athlete_groups(athlete_id, group_id) WHERE left_at IS NULL`,
  // staff (employees)
  `CREATE TABLE IF NOT EXISTS staff (
    id         text PRIMARY KEY,
    tenant_id  uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    name       text,
    data       jsonb NOT NULL DEFAULT '{}',
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE INDEX IF NOT EXISTS idx_staff_tenant ON staff(tenant_id)`,
  // doc 18 — one-time deviations from a group's recurring schedule
  `CREATE TABLE IF NOT EXISTS session_exceptions (
    id         text PRIMARY KEY,
    tenant_id  uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    group_id   text,
    kind       text,
    start_time timestamptz,
    data       jsonb NOT NULL DEFAULT '{}',
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE INDEX IF NOT EXISTS idx_session_exceptions_tenant ON session_exceptions(tenant_id)`,
  `CREATE INDEX IF NOT EXISTS idx_session_exceptions_group ON session_exceptions(group_id)`,
  `CREATE INDEX IF NOT EXISTS idx_session_exceptions_start ON session_exceptions(start_time)`,
  // doc 18 — an athlete's personal version of one group session (adapted / replaced)
  `CREATE TABLE IF NOT EXISTS session_athlete_plans (
    id            text PRIMARY KEY,
    tenant_id     uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    occurrence_id text,
    athlete_id    text,
    data          jsonb NOT NULL DEFAULT '{}',
    created_at    timestamptz NOT NULL DEFAULT now(),
    updated_at    timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE INDEX IF NOT EXISTS idx_session_athlete_plans_tenant ON session_athlete_plans(tenant_id)`,
  `CREATE INDEX IF NOT EXISTS idx_session_athlete_plans_occ ON session_athlete_plans(occurrence_id)`,
  `CREATE INDEX IF NOT EXISTS idx_session_athlete_plans_athlete ON session_athlete_plans(athlete_id)`,
  // doc 18 §6 — races / tests / camps / goals of a group or an athlete
  `CREATE TABLE IF NOT EXISTS goal_events (
    id         text PRIMARY KEY,
    tenant_id  uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    owner_id   text,
    event_date text,
    data       jsonb NOT NULL DEFAULT '{}',
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE INDEX IF NOT EXISTS idx_goal_events_tenant ON goal_events(tenant_id)`,
  `CREATE INDEX IF NOT EXISTS idx_goal_events_owner ON goal_events(owner_id)`,
  `CREATE INDEX IF NOT EXISTS idx_goal_events_date ON goal_events(event_date)`,
  // doc 18 §6 — individual race plan + review per goal and athlete
  `CREATE TABLE IF NOT EXISTS goal_athlete_plans (
    id         text PRIMARY KEY,
    tenant_id  uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    goal_id    text,
    athlete_id text,
    data       jsonb NOT NULL DEFAULT '{}',
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE INDEX IF NOT EXISTS idx_goal_athlete_plans_tenant ON goal_athlete_plans(tenant_id)`,
  `CREATE INDEX IF NOT EXISTS idx_goal_athlete_plans_goal ON goal_athlete_plans(goal_id)`,
  `CREATE INDEX IF NOT EXISTS idx_goal_athlete_plans_athlete ON goal_athlete_plans(athlete_id)`,
  // org-level settings, one document per key
  `CREATE TABLE IF NOT EXISTS app_settings (
    id         text PRIMARY KEY,
    tenant_id  uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    data       jsonb NOT NULL DEFAULT '{}',
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE INDEX IF NOT EXISTS idx_app_settings_tenant ON app_settings(tenant_id)`,
  // doc 18 — manual execution report of one session (id = occurrence id)
  `CREATE TABLE IF NOT EXISTS session_reports (
    id         text PRIMARY KEY,
    tenant_id  uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    data       jsonb NOT NULL DEFAULT '{}',
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE INDEX IF NOT EXISTS idx_session_reports_tenant ON session_reports(tenant_id)`,
  // organisation settings (seasons)
  `CREATE TABLE IF NOT EXISTS seasons (
    id         text PRIMARY KEY,
    tenant_id  uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    data       jsonb NOT NULL DEFAULT '{}',
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE INDEX IF NOT EXISTS idx_seasons_tenant ON seasons(tenant_id)`,
  // organisation settings (branches)
  `CREATE TABLE IF NOT EXISTS branches (
    id         text PRIMARY KEY,
    tenant_id  uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    data       jsonb NOT NULL DEFAULT '{}',
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE INDEX IF NOT EXISTS idx_branches_tenant ON branches(tenant_id)`,
  // organisation settings (test_catalog)
  `CREATE TABLE IF NOT EXISTS test_catalog (
    id         text PRIMARY KEY,
    tenant_id  uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    data       jsonb NOT NULL DEFAULT '{}',
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE INDEX IF NOT EXISTS idx_test_catalog_tenant ON test_catalog(tenant_id)`,
  // organisation settings (professionals)
  `CREATE TABLE IF NOT EXISTS professionals (
    id         text PRIMARY KEY,
    tenant_id  uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    data       jsonb NOT NULL DEFAULT '{}',
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE INDEX IF NOT EXISTS idx_professionals_tenant ON professionals(tenant_id)`,
  // reusable workout blocks (fixed warm-up, technique block, cool-down...)
  `CREATE TABLE IF NOT EXISTS workout_blocks (
    id         text PRIMARY KEY,
    tenant_id  uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    data       jsonb NOT NULL DEFAULT '{}',
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE INDEX IF NOT EXISTS idx_workout_blocks_tenant ON workout_blocks(tenant_id)`,
  // pools with lanes
  `CREATE TABLE IF NOT EXISTS facilities (
    id         text PRIMARY KEY,
    tenant_id  uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    data       jsonb NOT NULL DEFAULT '{}',
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE INDEX IF NOT EXISTS idx_facilities_tenant ON facilities(tenant_id)`,
  // levels / lanes of one group session (id = occurrence id)
  `CREATE TABLE IF NOT EXISTS session_splits (
    id         text PRIMARY KEY,
    tenant_id  uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    data       jsonb NOT NULL DEFAULT '{}',
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE INDEX IF NOT EXISTS idx_session_splits_tenant ON session_splits(tenant_id)`,
  // gym exercises the organisation added to the exercise catalog (name, equipment, muscles)
  `CREATE TABLE IF NOT EXISTS custom_exercises (
    id         text PRIMARY KEY,
    tenant_id  uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    data       jsonb NOT NULL DEFAULT '{}',
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE INDEX IF NOT EXISTS idx_custom_exercises_tenant ON custom_exercises(tenant_id)`,
  // the watch: an athlete linked to their Intervals.icu account (id = athlete id)
  `CREATE TABLE IF NOT EXISTS watch_links (
    id         text PRIMARY KEY,
    tenant_id  uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    data       jsonb NOT NULL DEFAULT '{}',
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE INDEX IF NOT EXISTS idx_watch_links_tenant ON watch_links(tenant_id)`,
  // the watch: a session sent to it (id = occurrence id __ athlete id)
  `CREATE TABLE IF NOT EXISTS watch_events (
    id         text PRIMARY KEY,
    tenant_id  uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    data       jsonb NOT NULL DEFAULT '{}',
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE INDEX IF NOT EXISTS idx_watch_events_tenant ON watch_events(tenant_id)`,
  // the watch: activities it recorded (id = provider-activity id)
  `CREATE TABLE IF NOT EXISTS device_activities (
    id         text PRIMARY KEY,
    tenant_id  uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    data       jsonb NOT NULL DEFAULT '{}',
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE INDEX IF NOT EXISTS idx_device_activities_tenant ON device_activities(tenant_id)`,
  // test protocols the coaches built (library)
  `CREATE TABLE IF NOT EXISTS test_protocols (
    id         text PRIMARY KEY,
    tenant_id  uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    data       jsonb NOT NULL DEFAULT '{}',
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE INDEX IF NOT EXISTS idx_test_protocols_tenant ON test_protocols(tenant_id)`,
  // a test done by an athlete in a session (id = occurrence__athlete)
  `CREATE TABLE IF NOT EXISTS test_runs (
    id         text PRIMARY KEY,
    tenant_id  uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    data       jsonb NOT NULL DEFAULT '{}',
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE INDEX IF NOT EXISTS idx_test_runs_tenant ON test_runs(tenant_id)`,
];

export async function ensureSchema(): Promise<void> {
  try {
    // an empty database (a new environment): create every table from schema.sql first
    const { rows } = await pool.query<{ t: string | null }>(`SELECT to_regclass('public.tenants')::text AS t`);
    if (!rows[0]?.t) {
      await pool.query(fs.readFileSync(path.join(__dirname, "schema.sql"), "utf8"));
      logger.info("Empty database: schema.sql applied");
    }
    for (const sql of PATCHES) await pool.query(sql);
    logger.info("Schema patches applied");
  } catch (err) {
    logger.error("Failed to apply schema patches: " + err);
  }
}
