/**
 * Backup: dumps EVERY table of the public schema (found automatically, so new tables are never forgotten)
 * to a timestamped local JSON file, then prunes old backups.
 *
 * Usage:  npm run backup
 * Which database: BACKUP_DATABASE_URL from server/.env.backup (production) when that file exists, else DATABASE_URL (.env).
 * Output: server/backups/backup-prod-<timestamp>.json (production) or backup-<timestamp>.json  (gitignored - data is private)
 * Keeps:  the newest KEEP backups of each kind (default 30; env BACKUP_KEEP)
 * Schedule daily (Windows): scripts/schedule-backup.ps1
 * Restore: npm run restore -- <file> [--dry-run]
 */
import dotenv from "dotenv";
import fs from "fs";
import path from "path";
import { Pool } from "pg";

dotenv.config({ path: path.join(__dirname, "../.env.backup"), quiet: true }); // production, when the file is there
dotenv.config({ path: path.join(__dirname, "../.env"), quiet: true });

const BACKUP_DIR = path.join(__dirname, "../backups");
const KEEP = Number(process.env.BACKUP_KEEP ?? 30);
const PROD = !!process.env.BACKUP_DATABASE_URL;
const PREFIX = PROD ? "backup-prod-" : "backup-";

async function main() {
  const pool = new Pool({
    connectionString: process.env.BACKUP_DATABASE_URL || process.env.DATABASE_URL,
    ssl: process.env.PGSSL === "true" ? { rejectUnauthorized: false } : undefined,
  });

  try {
    const { rows: tables } = await pool.query<{ table_name: string }>(
      `SELECT table_name FROM information_schema.tables
       WHERE table_schema = 'public' AND table_type = 'BASE TABLE' ORDER BY table_name`
    );

    const data: Record<string, unknown[]> = {};
    const counts: Record<string, number> = {};
    let total = 0;
    for (const { table_name } of tables) {
      const { rows } = await pool.query(`SELECT to_jsonb(t) AS r FROM "${table_name}" t`);
      data[table_name] = rows.map((x) => x.r);
      counts[table_name] = rows.length;
      total += rows.length;
    }

    fs.mkdirSync(BACKUP_DIR, { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/g, "-");
    const file = path.join(BACKUP_DIR, `${PREFIX}${stamp}.json`);
    fs.writeFileSync(file, JSON.stringify({ _meta: { exportedAt: new Date().toISOString(), version: 2, source: PROD ? "production" : "development", counts }, tables: data }));

    // sanity: refuse to call an empty dump a success
    if (total === 0) throw new Error("backup contains 0 rows - refusing to report success");
    console.log(`Backup OK (${PROD ? "production" : "development"}): ${tables.length} tables, ${total} rows -> ${file}`);

    const old = fs
      .readdirSync(BACKUP_DIR)
      .filter((f) => f.startsWith(PREFIX) && f.endsWith(".json") && (PROD || !f.startsWith("backup-prod-")))
      .sort()
      .reverse()
      .slice(KEEP);
    for (const f of old) fs.unlinkSync(path.join(BACKUP_DIR, f));
    if (old.length) console.log(`Pruned ${old.length} old backup(s) (keeping ${KEEP}).`);
  } catch (err) {
    console.error("Backup failed:", err);
    process.exitCode = 1;
  } finally {
    await pool.end();
  }
}

main();
