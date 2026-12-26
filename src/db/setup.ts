// Creates the tables and loads the dataset in the database at DATABASE_URL. Safe to run repeatedly.
// Vercel runs it before every build (see "vercel-build" in package.json). By hand: npm run db:setup
import { config } from "dotenv";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Pool } from "pg";
import * as schema from "./schema";
import { seed } from "./seed";

config({ path: ".env.local", quiet: true });

async function main() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not set. Add it to .env.local or to the Vercel project settings.");
  const pool = new Pool({ connectionString: url, max: 1 });
  const db = drizzle(pool, { schema });
  await migrate(db, { migrationsFolder: "drizzle" });
  await seed(db);
  const { rows } = await pool.query("select (select count(*) from restaurants) as r, (select count(*) from dishes) as d");
  console.log(`Database ready: ${rows[0].r} restaurants, ${rows[0].d} dishes.`);
  await pool.end();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
