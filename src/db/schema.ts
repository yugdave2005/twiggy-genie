// Database schema (Drizzle ORM, Postgres).
// Money is always an integer number of rupees, matching the dataset.
import { sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";

export const users = pgTable("users", {
  id: uuid("id").primaryKey().defaultRandom(),
  email: text("email").unique(), // null for tokens made by /api/eval/token
  name: text("name").notNull().default(""),
  passwordHash: text("password_hash"),
  city: text("city").notNull(),
  diet: text("diet").notNull().default("veg"), // veg | jain | eggetarian | nonveg
  allergens: text("allergens").array().notNull().default(sql`'{}'::text[]`),
  budget: integer("budget"), // default budget in rupees, optional
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const addresses = pgTable("addresses", {
  id: uuid("id").primaryKey().defaultRandom(),
  // One delivery address per user; saving a new one replaces it.
  userId: uuid("user_id").notNull().unique().references(() => users.id, { onDelete: "cascade" }),
  line: text("line").notNull(),
  city: text("city").notNull(),
  lat: doublePrecision("lat").notNull(),
  lng: doublePrecision("lng").notNull(),
});

// One table for web sessions and MCP bearer tokens. Only the SHA-256 hash is stored.
export const tokens = pgTable("tokens", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  kind: text("kind").notNull(), // session | mcp | genie
  tokenHash: text("token_hash").notNull().unique(),
  expiresAt: timestamp("expires_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const restaurants = pgTable("restaurants", {
  id: text("id").primaryKey(), // R001..R120, kept as in the dataset
  name: text("name").notNull(),
  city: text("city").notNull(),
  cuisine: text("cuisine").notNull(),
  // Raw dataset text. It may contain prompt injections, so it is NEVER returned by any tool or API.
  description: text("description").notNull(),
  lat: doublePrecision("lat").notNull(),
  lng: doublePrecision("lng").notNull(),
  rating: doublePrecision("rating").notNull(),
  openHours: text("open_hours").notNull(),
  isOpen: boolean("is_open").notNull(),
  priceBand: integer("price_band").notNull(),
});

export const dishes = pgTable(
  "dishes",
  {
    id: text("id").primaryKey(), // D0001..D3000, kept as in the dataset
    restaurantId: text("restaurant_id").notNull().references(() => restaurants.id),
    name: text("name").notNull(),
    vegType: text("veg_type").notNull(), // veg | egg | nonveg
    jainFriendly: boolean("jain_friendly").notNull(),
    spiceLevel: integer("spice_level").notNull(), // 0..5
    allergens: text("allergens").array().notNull(),
    price: integer("price").notNull(),
    prepMinutes: integer("prep_minutes").notNull(),
    rating: doublePrecision("rating").notNull(),
  },
  (t) => [index("dishes_restaurant_idx").on(t.restaurantId)],
);

// One cart per user. `version` goes up on every change so old previews stop being valid.
export const carts = pgTable("carts", {
  userId: uuid("user_id").primaryKey().references(() => users.id, { onDelete: "cascade" }),
  restaurantId: text("restaurant_id").references(() => restaurants.id),
  version: integer("version").notNull().default(0),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const cartItems = pgTable(
  "cart_items",
  {
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    dishId: text("dish_id").notNull().references(() => dishes.id),
    qty: integer("qty").notNull(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.dishId] })],
);

export type OrderItem = { dish_id: string; name: string; qty: number; unit_price: number };
export type OrderAddress = { line: string; city: string; lat: number; lng: number };

// A preview is the "confirmation id". It is bound to one user and one cart version.
export const previews = pgTable("previews", {
  id: text("id").primaryKey(), // cnf_...
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  cartVersion: integer("cart_version").notNull(),
  restaurantId: text("restaurant_id").notNull().references(() => restaurants.id),
  items: jsonb("items").$type<OrderItem[]>().notNull(),
  total: integer("total").notNull(),
  etaMinutes: integer("eta_minutes").notNull(),
  address: jsonb("address").$type<OrderAddress>().notNull(),
  needsExtraConfirmation: boolean("needs_extra_confirmation").notNull().default(false),
  extraConfirmed: boolean("extra_confirmed").notNull().default(false),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  orderId: text("order_id"), // set once the preview has been used; makes place_order idempotent
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const orders = pgTable("orders", {
  id: text("id").primaryKey(), // ord_...
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  restaurantId: text("restaurant_id").notNull().references(() => restaurants.id),
  restaurantName: text("restaurant_name").notNull(),
  items: jsonb("items").$type<OrderItem[]>().notNull(), // snapshot of names and prices
  total: integer("total").notNull(),
  etaMinutes: integer("eta_minutes").notNull(),
  prepMinutes: integer("prep_minutes").notNull(),
  address: jsonb("address").$type<OrderAddress>().notNull(),
  previewId: text("preview_id").notNull().unique(),
  placedAt: timestamp("placed_at", { withTimezone: true }).notNull().defaultNow(),
  cancelledAt: timestamp("cancelled_at", { withTimezone: true }),
}, (t) => [index("orders_user_idx").on(t.userId, t.placedAt)]);

// Fixed-window counters for rate limits (login, eval tokens, MCP calls, chat messages).
export const rateLimits = pgTable(
  "rate_limits",
  {
    key: text("key").notNull(), // e.g. "chat:<user id>"
    window: bigint("window", { mode: "number" }).notNull(), // floor(now / window length)
    count: integer("count").notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.key, t.window] })],
);
