// npm run demo:reset — wipes every submission (and what it created), reseeds the vendor master, so every
// rehearsal starts clean (SPEC.md §13). Runs against DATABASE_URL (Neon) if set, else the local PGlite.
import { getDb } from "../src/db/client";
import { resetDemo } from "../src/lib/lifecycle";

getDb()
  .then(async (db) => {
    await resetDemo(db);
    console.log("Demo data reset: submissions, runs, documents, messages, tasks, invites and the audit log cleared; vendor master reseeded.");
    process.exit(0);
  })
  .catch((e) => {
    console.error(e);
    process.exit(1);
  });
