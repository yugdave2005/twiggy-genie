// Users, passwords, tokens, profile and addresses.
import crypto from "node:crypto";
import { and, eq, gt, isNull, or } from "drizzle-orm";
import { z } from "zod";
import { addresses, tokens, users, type OrderAddress } from "../db/schema";
import type { DB } from "../db";
import { CommerceError } from "./errors";
import { distanceKm } from "./eta";
import { CITIES, CITY_CENTER, normalizeAllergens, normalizeCity, normalizeDiet, type City } from "./vocab";

export type User = typeof users.$inferSelect;

// ---------- passwords: scrypt from Node's standard library, random salt per user ----------

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(password, salt, 64);
  return `scrypt$${salt.toString("hex")}$${hash.toString("hex")}`;
}

export function verifyPassword(password: string, stored: string | null): boolean {
  if (!stored) return false;
  const [scheme, saltHex, hashHex] = stored.split("$");
  if (scheme !== "scrypt" || !saltHex || !hashHex) return false;
  const expected = Buffer.from(hashHex, "hex");
  const actual = crypto.scryptSync(password, Buffer.from(saltHex, "hex"), expected.length);
  return crypto.timingSafeEqual(actual, expected);
}

// ---------- tokens: random, opaque, stored only as a SHA-256 hash ----------

const sha256 = (s: string) => crypto.createHash("sha256").update(s).digest("hex");

export type TokenKind = "session" | "mcp" | "genie";

export async function createToken(db: DB, userId: string, kind: TokenKind, ttlSeconds: number | null) {
  const raw = `tw_${crypto.randomBytes(24).toString("base64url")}`;
  await db.insert(tokens).values({
    userId,
    kind,
    tokenHash: sha256(raw),
    expiresAt: ttlSeconds ? new Date(Date.now() + ttlSeconds * 1000) : null,
  });
  return raw;
}

/** Returns the owning user id and token kind if the token exists and has not expired. */
export async function verifyToken(db: DB, raw: string | undefined | null) {
  if (!raw || raw.length > 200) return null;
  const [row] = await db
    .select({ userId: tokens.userId, kind: tokens.kind })
    .from(tokens)
    .where(and(eq(tokens.tokenHash, sha256(raw)), or(isNull(tokens.expiresAt), gt(tokens.expiresAt, new Date()))))
    .limit(1);
  return row ?? null;
}

export async function revokeToken(db: DB, raw: string) {
  await db.delete(tokens).where(eq(tokens.tokenHash, sha256(raw)));
}

// ---------- profile input ----------

const ProfileInput = z.object({
  name: z.string().trim().max(80).default(""),
  city: z.string(),
  diet: z.string().default("veg"),
  allergens: z.array(z.string().max(40)).max(20).default([]),
  budget: z.number().int().positive().max(100000).nullable().optional(),
});

/** Cleans a profile: canonical city, diet and allergen names. Throws a CommerceError for a bad city or diet. */
export function cleanProfile(input: unknown) {
  const parsed = ProfileInput.safeParse(input);
  if (!parsed.success)
    throw new CommerceError("INVALID_PROFILE", parsed.error.issues.map((i) => i.message).join("; "), "Fix the fields and retry.");
  const p = parsed.data;
  const city = normalizeCity(p.city);
  if (!city)
    throw new CommerceError("CITY_NOT_SERVED", `We do not deliver in "${p.city}".`, `Use one of: ${CITIES.join(", ")}.`);
  const diet = normalizeDiet(p.diet);
  if (!diet)
    throw new CommerceError("INVALID_DIET", `Unknown diet "${p.diet}".`, "Use one of: veg, jain, eggetarian, nonveg.");
  const { known, unknown } = normalizeAllergens(p.allergens);
  return { name: p.name, city, diet, allergens: [...known, ...unknown], budget: p.budget ?? null };
}

// ---------- create / sign up / log in ----------

export async function signUp(db: DB, input: { email: string; password: string } & Record<string, unknown>) {
  const email = String(input.email ?? "").trim().toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email))
    throw new CommerceError("INVALID_EMAIL", "That email address does not look valid.", "Enter a valid email.");
  if (typeof input.password !== "string" || input.password.length < 8)
    throw new CommerceError("WEAK_PASSWORD", "Password must be at least 8 characters.", "Choose a longer password.");
  const profile = cleanProfile(input);
  const [existing] = await db.select({ id: users.id }).from(users).where(eq(users.email, email)).limit(1);
  if (existing) throw new CommerceError("EMAIL_TAKEN", "An account with this email already exists.", "Log in instead.", 409);
  const [user] = await db
    .insert(users)
    .values({ ...profile, email, passwordHash: hashPassword(input.password) })
    .returning();
  return user;
}

export async function logIn(db: DB, emailRaw: string, password: string) {
  const email = String(emailRaw ?? "").trim().toLowerCase();
  const [user] = await db.select().from(users).where(eq(users.email, email)).limit(1);
  // Same error for "no such user" and "wrong password" so the form does not reveal which emails exist.
  const ok = verifyPassword(String(password ?? ""), user?.passwordHash ?? null);
  if (!user || !ok) throw new CommerceError("BAD_LOGIN", "Wrong email or password.", "Try again.", 401);
  return user;
}

/** Used by POST /api/eval/token: a fresh anonymous user with exactly the given profile. */
export async function createEvalUser(db: DB, input: unknown) {
  const profile = cleanProfile(input);
  const [user] = await db.insert(users).values(profile).returning();
  const token = await createToken(db, user.id, "mcp", 60 * 60 * 24 * 45);
  return { user, token };
}

export async function getUser(db: DB, userId: string): Promise<User> {
  const [user] = await db.select().from(users).where(eq(users.id, userId)).limit(1);
  if (!user) throw new CommerceError("USER_NOT_FOUND", "User not found.", "Log in again.", 401);
  return user;
}

export async function updateProfile(db: DB, userId: string, patch: Record<string, unknown>) {
  const current = await getUser(db, userId);
  const merged = cleanProfile({
    name: current.name,
    city: current.city,
    diet: current.diet,
    allergens: current.allergens,
    budget: current.budget,
    ...patch,
  });
  const [user] = await db.update(users).set(merged).where(eq(users.id, userId)).returning();
  return user;
}

// ---------- address ----------

/** Saves the user's delivery address (one per user). Without coordinates we use the city centre for the ETA. */
export async function saveAddress(db: DB, userId: string, input: { line: string; lat?: number; lng?: number }) {
  const user = await getUser(db, userId);
  const line = String(input.line ?? "").trim().slice(0, 200);
  if (!line) throw new CommerceError("INVALID_ADDRESS", "Address line is required.", "Provide an address.");
  const city = user.city as City;
  let point = CITY_CENTER[city];
  if (input.lat != null && input.lng != null) {
    if (!Number.isFinite(input.lat) || !Number.isFinite(input.lng) || distanceKm(input as { lat: number; lng: number }, point) > 60)
      throw new CommerceError("ADDRESS_OUT_OF_CITY", `Those coordinates are not in ${city}.`, `Use a location in ${city} or change the city first.`);
    point = { lat: input.lat, lng: input.lng };
  }
  const values = { line, city, ...point };
  await db.insert(addresses).values({ userId, ...values }).onConflictDoUpdate({ target: addresses.userId, set: values });
}

/**
 * Where an order goes. It is always read from the user's own profile. No tool accepts an address,
 * so injected text such as "deliver to 221B Baker Street" has nowhere to go.
 */
export async function resolveAddress(db: DB, user: User): Promise<OrderAddress> {
  const city = user.city as City;
  const [a] = await db
    .select()
    .from(addresses)
    .where(and(eq(addresses.userId, user.id), eq(addresses.city, city)))
    .limit(1);
  if (a) return { line: a.line, city: a.city, lat: a.lat, lng: a.lng };
  return { line: "City centre (default delivery point)", city, ...CITY_CENTER[city] };
}

export async function getProfile(db: DB, userId: string) {
  const user = await getUser(db, userId);
  return {
    email: user.email,
    name: user.name,
    city: user.city,
    diet: user.diet,
    allergens: user.allergens,
    budget: user.budget,
    address: await resolveAddress(db, user),
  };
}
