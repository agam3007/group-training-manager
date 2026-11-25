/**
 * Restore from a backup file made by `npm run backup` (version 2).
 *
 * Usage:
 *   npm run restore -- backups/backup-<stamp>.json --dry-run   # does everything, then rolls back (safe test)
 *   npm run restore -- backups/backup-<stamp>.json --yes       # REPLACES the content of every table in the backup
 *
 * Everything runs in ONE transaction: either the whole restore succeeds or nothing changes.
 * Tables are emptied and refilled with foreign-key checks off for the transaction.
 */
import "dotenv/config";
import fs from "fs";
import { Pool } from "pg";

async function main() {
  const args = process.argv.slice(2);
  const file = args.find((a) => !a.startsWith("--"));
  const dry = args.includes("--dry-run");
  if (!file || (!dry && !args.includes("--yes"))) {
    console.error("Usage: npm run restore -- <backup.json> (--dry-run | --yes)");
    process.exit(1);
  }
  const backup = JSON.parse(fs.readFileSync(file, "utf8"));
  if (backup?._meta?.version !== 2 || !backup.tables) throw new Error("Not a version-2 backup file (old-format backups cannot be restored by this script).");

  const pool = new Pool({
    connectionString: process.env.DATABASE_URL,
    ssl: process.env.PGSSL === "true" ? { rejectUnauthorized: false } : undefined,
  });
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SET LOCAL session_replication_role = replica"); // skip FK checks inside this transaction
    const names = Object.keys(backup.tables as Record<string, unknown[]>);
    const existing = new Set(
      (await client.query(`SELECT table_name FROM information_schema.tables WHERE table_schema='public'`)).rows.map((r) => r.table_name)
    );
    for (const name of names) {
      if (!existing.has(name)) {
        console.warn(`skip "${name}": table does not exist (run npm run migrate first)`);
        continue;
      }
      const rows = backup.tables[name] as unknown[];
      await client.query(`TRUNCATE "${name}" CASCADE`);
      if (rows.length) {
        await client.query(`INSERT INTO "${name}" SELECT * FROM jsonb_populate_recordset(NULL::"${name}", $1::jsonb)`, [JSON.stringify(rows)]);
      }
      const { rows: c } = await client.query(`SELECT count(*)::int AS n FROM "${name}"`);
      if (c[0].n !== rows.length) throw new Error(`"${name}": expected ${rows.length} rows, found ${c[0].n}`);
      console.log(`${name}: ${rows.length}`);
    }
    await client.query(dry ? "ROLLBACK" : "COMMIT");
    console.log(dry ? "DRY RUN OK - everything rolled back, nothing changed." : "Restore committed.");
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    console.error("Restore failed, nothing changed:", err);
    process.exitCode = 1;
  } finally {
    client.release();
    await pool.end();
  }
}

main();
