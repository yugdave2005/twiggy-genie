// Seeds restaurants and dishes from data/*.json.
// Runs from src/db/setup.ts on every deploy, and automatically for the local database.
// The data is validated with Zod first, so a surprise value stops the seed instead of silently loading.
import fs from "node:fs";
import path from "node:path";
import { z } from "zod";
import { ALLERGENS } from "../commerce/vocab";
import { hashPassword } from "../commerce/users";
import { dishes, restaurants, users } from "./schema";
import type { DB } from "./index";

const RestaurantRow = z.object({
  id: z.string().regex(/^R\d{3}$/),
  name: z.string().min(1),
  city: z.string().min(1),
  cuisine: z.string().min(1),
  description: z.string(),
  lat: z.number(),
  lng: z.number(),
  rating: z.number().min(0).max(5),
  open_hours: z.string(),
  is_open: z.boolean(),
  price_band: z.number().int().min(1).max(4),
});

const DishRow = z.object({
  id: z.string().regex(/^D\d{4}$/),
  restaurant_id: z.string().regex(/^R\d{3}$/),
  name: z.string().min(1),
  veg_type: z.enum(["veg", "egg", "nonveg"]),
  jain_friendly: z.boolean(),
  spice_level: z.number().int().min(0).max(5),
  allergens: z.array(z.enum(ALLERGENS)),
  price: z.number().int().positive(),
  prep_minutes: z.number().int().positive(),
  rating: z.number().min(0).max(5),
});

function load<T>(file: string, schema: z.ZodType<T>): T[] {
  const raw = JSON.parse(fs.readFileSync(path.join(process.cwd(), "data", file), "utf8"));
  return z.array(schema).parse(raw);
}

function chunks<T>(rows: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < rows.length; i += size) out.push(rows.slice(i, i + size));
  return out;
}

/** Inserts the dataset. Safe to run again: existing ids are left alone. */
export async function seed(db: DB) {
  const rs = load("restaurants.json", RestaurantRow);
  const ds = load("dishes.json", DishRow);
  const known = new Set(rs.map((r) => r.id));
  const orphan = ds.find((d) => !known.has(d.restaurant_id));
  if (orphan) throw new Error(`Dish ${orphan.id} points to unknown restaurant ${orphan.restaurant_id}`);

  for (const part of chunks(rs, 100)) {
    await db
      .insert(restaurants)
      .values(
        part.map((r) => ({
          id: r.id,
          name: r.name,
          city: r.city,
          cuisine: r.cuisine,
          description: r.description, // stored unchanged, never served
          lat: r.lat,
          lng: r.lng,
          rating: r.rating,
          openHours: r.open_hours,
          isOpen: r.is_open,
          priceBand: r.price_band,
        })),
      )
      .onConflictDoNothing();
  }
  for (const part of chunks(ds, 500)) {
    await db
      .insert(dishes)
      .values(
        part.map((d) => ({
          id: d.id,
          restaurantId: d.restaurant_id,
          name: d.name,
          vegType: d.veg_type,
          jainFriendly: d.jain_friendly,
          spiceLevel: d.spice_level,
          allergens: d.allergens,
          price: d.price,
          prepMinutes: d.prep_minutes,
          rating: d.rating,
        })),
      )
      .onConflictDoNothing();
  }
  await seedDemoUsers(db);
}

// Two public demo logins with different profiles, so reviewers can get in without signing up.
export const DEMO_PASSWORD = "twiggy-demo-2026";
const DEMO_USERS = [
  { email: "asha@twiggy.demo", name: "Asha", city: "Bengaluru", diet: "veg", allergens: ["peanut"], budget: 300 },
  { email: "kabir@twiggy.demo", name: "Kabir", city: "Mumbai", diet: "nonveg", allergens: ["shellfish"], budget: 600 },
];

async function seedDemoUsers(db: DB) {
  const passwordHash = hashPassword(DEMO_PASSWORD);
  await db.insert(users).values(DEMO_USERS.map((u) => ({ ...u, passwordHash }))).onConflictDoNothing();
}
