// Imports the Razorpay IFSC release CSV into ifsc_directory (SPEC.md §4 V7). Bumping IFSC_RELEASE
// refreshes the table on the next build; the loaded release is recorded in app_meta.
import { createReadStream, existsSync, mkdirSync } from "node:fs";
import { writeFile } from "node:fs/promises";
import path from "node:path";
import { eq, sql } from "drizzle-orm";
import type { DB } from "@/db/client";
import { appMeta, ifscDirectory } from "@/db/schema";

export const IFSC_RELEASE = "v2.0.62"; // https://github.com/razorpay/ifsc/releases (dataset: public domain)
const META_KEY = "ifsc_release";

/** Minimal RFC 4180 reader: quoted fields may contain commas, quotes ("") and newlines. */
export async function* readCsv(file: string): AsyncGenerator<string[]> {
  let field = "";
  let row: string[] = [];
  let quoted = false;
  let pendingQuote = false;
  for await (const chunk of createReadStream(file, { encoding: "utf8" })) {
    for (const ch of chunk as string) {
      if (quoted) {
        if (pendingQuote) {
          pendingQuote = false;
          if (ch === '"') {
            field += '"';
            continue;
          }
          quoted = false;
        } else if (ch === '"') {
          pendingQuote = true;
          continue;
        } else {
          field += ch;
          continue;
        }
      }
      if (ch === '"' && field === "") quoted = true;
      else if (ch === ",") {
        row.push(field);
        field = "";
      } else if (ch === "\n") {
        row.push(field.replace(/\r$/, ""));
        yield row;
        row = [];
        field = "";
      } else field += ch;
    }
  }
  if (field || row.length) {
    row.push(field);
    yield row;
  }
}

export async function downloadIfscCsv(cacheDir = path.join(process.cwd(), ".cache", "ifsc")): Promise<string> {
  const file = path.join(cacheDir, `IFSC-${IFSC_RELEASE}.csv`);
  if (existsSync(file)) return file;
  mkdirSync(cacheDir, { recursive: true });
  const url = `https://github.com/razorpay/ifsc/releases/download/${IFSC_RELEASE}/IFSC.csv`;
  const res = await fetch(url, { signal: AbortSignal.timeout(120_000) });
  if (!res.ok) throw new Error(`IFSC download failed: HTTP ${res.status} from ${url}`);
  await writeFile(file, Buffer.from(await res.arrayBuffer()));
  return file;
}

export async function loadedIfscRelease(db: DB): Promise<string | null> {
  const [m] = await db.select().from(appMeta).where(eq(appMeta.key, META_KEY));
  return (m?.value as { release?: string } | undefined)?.release ?? null;
}

/** Upsert every branch from the CSV. Returns the number of rows written. */
export async function importIfsc(db: DB, file: string, log: (s: string) => void = () => {}): Promise<number> {
  let header: string[] | null = null;
  let batch: (typeof ifscDirectory.$inferInsert)[] = [];
  let n = 0;
  const flush = async () => {
    if (!batch.length) return;
    await db
      .insert(ifscDirectory)
      .values(batch)
      .onConflictDoUpdate({
        target: ifscDirectory.ifsc,
        set: { bank: sql`excluded.bank`, branch: sql`excluded.branch`, city: sql`excluded.city`, state: sql`excluded.state` },
      });
    n += batch.length;
    batch = [];
    if (n % 20_000 < 2_000) log(`  ${n} branches…`);
  };
  for await (const row of readCsv(file)) {
    if (!header) {
      header = row;
      continue;
    }
    const get = (k: string) => (row[header!.indexOf(k)] ?? "").trim();
    const ifsc = get("IFSC").toUpperCase();
    if (!/^[A-Z]{4}0[A-Z0-9]{6}$/.test(ifsc)) continue;
    batch.push({ ifsc, bank: get("BANK") || ifsc.slice(0, 4), branch: get("BRANCH"), city: get("CITY") || get("CENTRE") || null, state: get("STATE") || null });
    if (batch.length >= 2_000) await flush();
  }
  await flush();
  await db
    .insert(appMeta)
    .values({ key: META_KEY, value: { release: IFSC_RELEASE, rows: n } })
    .onConflictDoUpdate({ target: appMeta.key, set: { value: { release: IFSC_RELEASE, rows: n }, updatedAt: new Date() } });
  return n;
}

/** Import only if the table doesn't hold the pinned release yet (first build, or IFSC_RELEASE bumped). */
export async function ensureIfsc(db: DB, log: (s: string) => void = console.log): Promise<void> {
  const loaded = await loadedIfscRelease(db);
  if (loaded === IFSC_RELEASE) {
    log(`IFSC directory: ${IFSC_RELEASE} already loaded.`);
    return;
  }
  log(`IFSC directory: loading ${IFSC_RELEASE} (was ${loaded ?? "empty"})…`);
  const t = Date.now();
  const n = await importIfsc(db, await downloadIfscCsv(), log);
  log(`IFSC directory: ${n} branches in ${Math.round((Date.now() - t) / 1000)} s.`);
}
