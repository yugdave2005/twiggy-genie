// Fixed-window rate limiting in Postgres, so it holds across serverless instances.
import { sql } from "drizzle-orm";
import { rateLimits } from "../db/schema";
import type { DB } from "../db";
import { CommerceError } from "./errors";

/** Counts one hit on `key` and throws once there are more than `max` in the current window. */
export async function rateLimit(db: DB, key: string, max: number, windowSeconds: number) {
  const window = Math.floor(Date.now() / 1000 / windowSeconds);
  const [row] = await db
    .insert(rateLimits)
    .values({ key, window, count: 1 })
    .onConflictDoUpdate({ target: [rateLimits.key, rateLimits.window], set: { count: sql`${rateLimits.count} + 1` } })
    .returning({ count: rateLimits.count });
  if (row.count > max) throw new CommerceError("RATE_LIMITED", "Too many requests.", "Wait a little and try again.", 429);
}
