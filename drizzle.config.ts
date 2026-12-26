import { defineConfig } from "drizzle-kit";

// Only used by `npm run db:generate` to turn src/db/schema.ts into SQL files in ./drizzle.
export default defineConfig({
  dialect: "postgresql",
  schema: "./src/db/schema.ts",
  out: "./drizzle",
});
