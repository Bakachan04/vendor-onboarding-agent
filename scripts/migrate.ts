// Applies migrations, the idempotent seed and the IFSC directory (only when its pinned release isn't loaded yet)
// to DATABASE_URL (Neon). Runs before `next build` on Vercel.
import { Pool } from "@neondatabase/serverless";
import { drizzle } from "drizzle-orm/neon-serverless";
import { migrate } from "drizzle-orm/neon-serverless/migrator";
import * as schema from "../src/db/schema";
import { seed } from "../src/db/seed";
import { ensureIfsc } from "../src/lib/ifsc-import";
import type { DB } from "../src/db/client";

async function main() {
  const url = process.env.DATABASE_URL;
  if (!url) {
    console.log("DATABASE_URL not set — local dev uses PGlite, which migrates itself. Skipping.");
    return;
  }
  const pool = new Pool({ connectionString: url });
  const db = drizzle({ client: pool, schema });
  await migrate(db, { migrationsFolder: "./drizzle" });
  await seed(db as unknown as DB);
  await ensureIfsc(db as unknown as DB);
  await pool.end();
  console.log("Migrated and seeded.");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
