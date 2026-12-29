/**
 * Copy one tenant (its row + every row with its tenant_id) from one database to another:
 * how the real data moves from the shared development database to production.
 *
 * Usage:
 *   SOURCE_DATABASE_URL=... TARGET_DATABASE_URL=... npm run copy-tenant -- AGAM            # dry run: copies, checks, rolls back
 *   SOURCE_DATABASE_URL=... TARGET_DATABASE_URL=... npm run copy-tenant -- AGAM --yes      # writes
 *
 * - The tenant is found by name (case ignored) or by id.
 * - Users (app_users, user_roles) are NOT copied: sign-in accounts belong to each Supabase project. The first person
 *   to sign in to the new environment becomes its owner (auth middleware bootstrap).
 * - The target must not have the tenant yet; the target's schema is created by starting the server once on it.
 * - Everything is one transaction on the target: all rows or nothing. The source is only read.
 */
import { Pool } from "pg";

const SKIP = new Set(["app_users", "user_roles"]);

const pool = (url: string | undefined, name: string) => {
  if (!url) throw new Error(`${name} is not set`);
  const local = /@(localhost|127\.0\.0\.1)[:/]/.test(url);
  return new Pool({ connectionString: url, ssl: local ? undefined : { rejectUnauthorized: false } });
};

async function tenantTables(p: Pool) {
  const { rows } = await p.query<{ table_name: string }>(
    `SELECT c.table_name FROM information_schema.columns c
     JOIN information_schema.tables t ON t.table_schema = c.table_schema AND t.table_name = c.table_name
     WHERE c.table_schema = 'public' AND c.column_name = 'tenant_id' AND t.table_type = 'BASE TABLE'
     ORDER BY c.table_name`
  );
  return rows.map((r) => r.table_name).filter((t) => !SKIP.has(t));
}

/** Parents before children (athletes before athlete_groups, programs before meso_blocks ...): foreign keys hold on insert. */
async function byDependencies(p: Pool, tables: string[]) {
  const { rows } = await p.query<{ child: string; parent: string }>(
    `SELECT c.conrelid::regclass::text AS child, c.confrelid::regclass::text AS parent
     FROM pg_constraint c JOIN pg_namespace n ON n.oid = c.connamespace
     WHERE c.contype = 'f' AND n.nspname = 'public'`
  );
  const strip = (t: string) => t.replace(/^public\./, "").replace(/"/g, "");
  const parents = new Map<string, Set<string>>(tables.map((t) => [t, new Set()]));
  for (const r of rows) {
    const child = strip(r.child);
    const parent = strip(r.parent);
    if (child !== parent && parents.has(child) && parents.has(parent)) parents.get(child)!.add(parent);
  }
  const out: string[] = [];
  const seen = new Set<string>();
  const visit = (t: string, path: Set<string>) => {
    if (seen.has(t)) return;
    if (path.has(t)) throw new Error(`foreign-key cycle at "${t}"`);
    path.add(t);
    for (const parent of parents.get(t)!) visit(parent, path);
    path.delete(t);
    seen.add(t);
    out.push(t);
  };
  for (const t of tables) visit(t, new Set());
  return out;
}

async function main() {
  const args = process.argv.slice(2);
  const key = args.find((a) => !a.startsWith("--"));
  const write = args.includes("--yes");
  if (!key) {
    console.error("Usage: npm run copy-tenant -- <tenant name or id> [--yes]");
    process.exit(1);
  }
  if (process.env.SOURCE_DATABASE_URL === process.env.TARGET_DATABASE_URL) throw new Error("source and target are the same database");

  const src = pool(process.env.SOURCE_DATABASE_URL, "SOURCE_DATABASE_URL");
  const dst = pool(process.env.TARGET_DATABASE_URL, "TARGET_DATABASE_URL");
  const client = await dst.connect();
  try {
    const { rows: found } = await src.query(`SELECT to_jsonb(t) AS r, t.id::text AS id, t.name FROM tenants t WHERE lower(t.name) = lower($1) OR t.id::text = $1`, [key]);
    if (found.length !== 1) throw new Error(found.length ? `"${key}" matches ${found.length} tenants: use the id` : `no tenant "${key}" in the source`);
    const tenant = found[0];
    console.log(`Tenant: ${tenant.name} (${tenant.id})`);

    const srcTables = await byDependencies(src, await tenantTables(src));
    const dstTables = new Set(await tenantTables(dst));
    if (!dstTables.size) throw new Error("the target has no tables yet: start the server on it once (it creates the schema), then run again");

    await client.query("BEGIN");
    const { rows: exists } = await client.query(`SELECT 1 FROM tenants WHERE id = $1`, [tenant.id]);
    if (exists.length) throw new Error("the target already has this tenant: nothing copied");
    await client.query(`INSERT INTO tenants SELECT * FROM jsonb_populate_record(NULL::tenants, $1::jsonb)`, [JSON.stringify(tenant.r)]);

    let total = 0;
    for (const name of srcTables) {
      if (!dstTables.has(name)) {
        console.warn(`skip "${name}": not in the target`);
        continue;
      }
      const { rows } = await src.query(`SELECT to_jsonb(t) AS r FROM "${name}" t WHERE tenant_id = $1`, [tenant.id]);
      if (rows.length) {
        await client.query(`INSERT INTO "${name}" SELECT * FROM jsonb_populate_recordset(NULL::"${name}", $1::jsonb)`, [JSON.stringify(rows.map((x) => x.r))]);
      }
      const { rows: c } = await client.query(`SELECT count(*)::int AS n FROM "${name}" WHERE tenant_id = $1`, [tenant.id]);
      if (c[0].n !== rows.length) throw new Error(`"${name}": expected ${rows.length} rows, found ${c[0].n}`);
      total += rows.length;
      console.log(`${name}: ${rows.length}`);
    }
    await client.query(write ? "COMMIT" : "ROLLBACK");
    console.log(write ? `Copied ${total} rows.` : `DRY RUN OK (${total} rows) - rolled back, nothing written. Add --yes to write.`);
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    console.error("Copy failed, nothing written:", err instanceof Error ? err.message : err);
    process.exitCode = 1;
  } finally {
    client.release();
    await Promise.all([src.end(), dst.end()]);
  }
}

main();
