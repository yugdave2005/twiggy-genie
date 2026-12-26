// Database connection.
// - With DATABASE_URL set (Neon in production): node-postgres pool.
// - Without it (local dev and tests): PGlite, a real Postgres running in-process.
// Both expose the same Drizzle query API, so the rest of the code does not care which one it gets.
import path from "node:path";
import { drizzle as drizzlePg } from "drizzle-orm/node-postgres";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as schema from "./schema";

export type DB = NodePgDatabase<typeof schema>;
export { schema };

async function applyLocalMigrations(db: DB) {
  const { migrate } = await import("drizzle-orm/pglite/migrator");
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  await migrate(db as any, { migrationsFolder: path.join(process.cwd(), "drizzle") });
}

/** A fresh in-memory database with the schema applied. Used by tests. */
export async function createMemoryDb(): Promise<DB> {
  const { PGlite } = await import("@electric-sql/pglite");
  const { drizzle } = await import("drizzle-orm/pglite");
  const client = new PGlite();
  const db = drizzle(client, { schema }) as unknown as DB;
  await applyLocalMigrations(db);
  return db;
}

const g = globalThis as unknown as { __twiggyDb?: Promise<DB> };

/** The shared database for the running app (one per server process). */
export function getDb(): Promise<DB> {
  if (!g.__twiggyDb) {
    g.__twiggyDb = (async () => {
      const url = process.env.DATABASE_URL;
      if (url) {
        // Migrations and seed for this path run once per deploy, in src/db/setup.ts.
        return drizzlePg(new Pool({ connectionString: url, max: 3 }), { schema });
      }
      if (process.env.NODE_ENV === "production" && process.env.VERCEL) {
        throw new Error("DATABASE_URL is required in production");
      }
      const { PGlite } = await import("@electric-sql/pglite");
      const { drizzle } = await import("drizzle-orm/pglite");
      const client = new PGlite(process.env.PGLITE_DIR ?? path.join(process.cwd(), ".pglite"));
      const db = drizzle(client, { schema }) as unknown as DB;
      await applyLocalMigrations(db);
      const { seed } = await import("./seed");
      await seed(db);
      return db;
    })();
  }
  return g.__twiggyDb;
}
