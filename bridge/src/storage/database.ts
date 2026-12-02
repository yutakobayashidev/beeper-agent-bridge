import { mkdirSync } from "node:fs";
import { dirname, isAbsolute, join } from "node:path";
import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import * as schema from "./schema";

// The packaged build sets BRIDGE_MIGRATIONS_DIR; from the source tree the folder sits two levels up.
const migrationsFolder = process.env.BRIDGE_MIGRATIONS_DIR ?? join(import.meta.dirname, "../../drizzle");

export function openDatabase(path: string) {
  if (path !== ":memory:" && !isAbsolute(path)) throw new Error("BRIDGE_DB_PATH must be an absolute path.");
  if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  const client = new Database(path, { timeout: 5000 });
  try {
    client.pragma("foreign_keys = ON");
    client.pragma("journal_mode = WAL");
    const database = drizzle(client, { schema });
    migrate(database, { migrationsFolder });
    return database;
  } catch (error) {
    client.close();
    throw error;
  }
}

export type BridgeDatabase = ReturnType<typeof openDatabase>;
