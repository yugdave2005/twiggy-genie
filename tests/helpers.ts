import { createMemoryDb, schema, type DB } from "../src/db";
import { seed } from "../src/db/seed";
import { createEvalUser } from "../src/commerce";

/** A fresh in-memory Postgres with the real dataset loaded. */
export async function freshDb(): Promise<DB> {
  const db = await createMemoryDb();
  await seed(db);
  return db;
}

export async function makeUser(
  db: DB,
  profile: { diet?: string; allergens?: string[]; city?: string; budget?: number } = {},
) {
  const { user, token } = await createEvalUser(db, {
    diet: "veg",
    allergens: [],
    city: "Bengaluru",
    ...profile,
  });
  return { id: user.id, token, user };
}

export const { dishes, restaurants, orders, previews } = schema;
