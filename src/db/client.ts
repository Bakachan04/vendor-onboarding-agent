// One database handle for the app.
// Production (Vercel): Neon over WebSockets — the HTTP driver has no interactive
// transactions, and we need them (outbox rows commit with the decision; invite
// redemption is atomic with submission creation). DECISIONS #11.
// Local dev and tests: PGlite (real Postgres compiled to WASM, in-process), used
// only when DATABASE_URL is unset, so the app runs with no account at all.
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import * as schema from "./schema";

export type DB = PgDatabase<PgQueryResultHKT, typeof schema>;

type Holder = { db?: Promise<DB> };
const g = globalThis as unknown as { __vodb?: Holder };
g.__vodb ??= {};

async function connect(): Promise<DB> {
  const url = process.env.DATABASE_URL;
  if (url) {
    const { Pool } = await import("@neondatabase/serverless");
    const { drizzle } = await import("drizzle-orm/neon-serverless");
    const pool = new Pool({ connectionString: url, max: 5 });
    return drizzle({ client: pool, schema }) as unknown as DB;
  }
  if (process.env.VERCEL) {
    throw new Error("DATABASE_URL is not set on Vercel; refusing to fall back to an in-memory database.");
  }
  const { PGlite } = await import("@electric-sql/pglite");
  const { drizzle } = await import("drizzle-orm/pglite");
  const { migrate } = await import("drizzle-orm/pglite/migrator");
  const dataDir = process.env.PGLITE_DIR ?? "./.pglite";
  const client = dataDir === "memory" ? new PGlite() : new PGlite(dataDir);
  const db = drizzle({ client, schema });
  await migrate(db, { migrationsFolder: "./drizzle" });
  const { seed } = await import("./seed");
  await seed(db as unknown as DB);
  return db as unknown as DB;
}

export function getDb(): Promise<DB> {
  g.__vodb!.db ??= connect().catch((e) => {
    g.__vodb!.db = undefined;
    throw e;
  });
  return g.__vodb!.db;
}

/** Rows from db.execute(sql`...`) — the Neon and PGlite drivers both return { rows }. */
export function rowsOf<T>(result: unknown): T[] {
  return ((result as { rows?: T[] }).rows ?? []) as T[];
}

export { schema };
