import { Database } from "bun:sqlite";
import { closeSync, openSync } from "node:fs";
import { join } from "node:path";
import { createDataFolder } from "./data-folder.ts";
import { MIGRATIONS } from "./migrations.ts";

/** Opens the database in the data folder, creating or upgrading it as needed. */
export function openDatabase(folder: string): Database {
  createDataFolder(folder);
  const path = join(folder, "loopwatch.db");
  // SQLite would let other users read a new file. Its extra files copy these permissions.
  closeSync(openSync(path, "a", 0o600));

  const db = new Database(path, { strict: true });
  try {
    db.run("PRAGMA busy_timeout = 5000");
    db.run("PRAGMA journal_mode = WAL");
    db.run("PRAGMA foreign_keys = ON");
    migrate(db);
    return db;
  } catch (error) {
    db.close();
    throw error;
  }
}

function migrate(db: Database) {
  const upgrade = db.transaction(() => {
    const row = db.query<{ user_version: number }, []>("PRAGMA user_version").get();
    const version = row?.user_version ?? 0;
    if (version > MIGRATIONS.length) {
      throw new Error("The database was created by a newer version of LoopWatch");
    }
    for (const sql of MIGRATIONS.slice(version)) db.run(sql);
    db.run(`PRAGMA user_version = ${MIGRATIONS.length}`);
  });
  // Takes the write lock before reading the version, so two servers cannot both upgrade.
  upgrade.immediate();
}
