// npm run ifsc:import — loads the pinned IFSC release into the current database
// (Neon if DATABASE_URL is set, else the local PGlite in ./.pglite). The build does the same via db:migrate.
import { getDb } from "../src/db/client";
import { ensureIfsc } from "../src/lib/ifsc-import";

getDb()
  .then((db) => ensureIfsc(db))
  .then(() => process.exit(0))
  .catch((e) => {
    console.error(e);
    process.exit(1);
  });
