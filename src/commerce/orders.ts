// Preview (confirmation id), place order, order status simulator, cancel.
import crypto from "node:crypto";
import { and, desc, eq, sql } from "drizzle-orm";
import { cartItems, carts, dishes, orders, previews, restaurants, type OrderAddress, type OrderItem } from "../db/schema";
import type { DB } from "../db";
import { CommerceError } from "./errors";
import { distanceKm, travelMinutes } from "./eta";
import { dishViolation, restrictionNotes, restrictionsOf } from "./safety";
import { getUser, resolveAddress } from "./users";
import { LIMITS } from "./vocab";

const newId = (prefix: string) => `${prefix}_${crypto.randomBytes(12).toString("base64url")}`;

type OrderRow = typeof orders.$inferSelect;

/**
 * Re-checks the whole cart against the current rules and builds the lines to order.
 * Used by BOTH preview_order and place_order, so a rule can't be skipped at the last step.
 */
async function validateCart(tx: Pick<DB, "select">, userId: string) {
  const user = await getUser(tx as DB, userId);
  const restr = restrictionsOf(user);
  const [cart] = await tx.select().from(carts).where(eq(carts.userId, userId)).limit(1);
  const rows = await tx
    .select({ qty: cartItems.qty, d: dishes })
    .from(cartItems)
    .innerJoin(dishes, eq(cartItems.dishId, dishes.id))
    .where(eq(cartItems.userId, userId))
    .orderBy(dishes.id);
  if (!cart || !cart.restaurantId || rows.length === 0)
    throw new CommerceError("CART_EMPTY", "The cart is empty.", "Add dishes with add_to_cart first.");
  const [r] = await tx.select().from(restaurants).where(eq(restaurants.id, cart.restaurantId)).limit(1);
  if (!r.isOpen)
    throw new CommerceError("RESTAURANT_CLOSED", `${r.name} is closed and cannot take orders.`, "Ask the user to pick another restaurant.");
  if (r.city !== user.city)
    throw new CommerceError("OUT_OF_CITY", `${r.name} is outside the delivery city (${user.city}).`, "Pick a restaurant in the user's city.");
  const bad = rows.map(({ d }) => ({ d, why: dishViolation(restr, d) })).filter((x) => x.why);
  if (bad.length)
    throw new CommerceError(
      "DISH_NOT_ALLOWED",
      `Cart contains dishes that break the user's saved diet or allergies: ${bad.map((b) => `${b.d.name} (${b.why})`).join("; ")}.`,
      "Remove those dishes with add_to_cart (mode set, quantity 0), then preview again.",
    );
  const items: OrderItem[] = rows.map(({ qty, d }) => ({ dish_id: d.id, name: d.name, qty, unit_price: d.price }));
  const total = items.reduce((s, i) => s + i.qty * i.unit_price, 0);
  if (total > LIMITS.MAX_ORDER_VALUE)
    throw new CommerceError("LIMIT_EXCEEDED", `An order cannot exceed ₹${LIMITS.MAX_ORDER_VALUE}.`, "Reduce quantities.");
  const prep = Math.max(...rows.map(({ d }) => d.prepMinutes));
  return { user, restr, cart, r, items, total, prep };
}

export type PreviewInput = { max_total?: number; acknowledge_high_value?: boolean };

/** Step 1 of ordering. Creates a single-use, expiring confirmation id bound to this user and this exact cart. */
export async function previewOrder(db: DB, userId: string, input: PreviewInput = {}) {
  return db.transaction(async (tx) => {
    await tx.insert(carts).values({ userId }).onConflictDoNothing();
    await tx.select().from(carts).where(eq(carts.userId, userId)).for("update");
    const v = await validateCart(tx as unknown as DB, userId);

    if (input.max_total != null && v.total > input.max_total)
      throw new CommerceError(
        "BUDGET_EXCEEDED",
        `The total ₹${v.total} is above the stated budget of ₹${input.max_total}.`,
        "Remove or swap items to get under the budget, or ask the user whether to raise it.",
      );

    const address = await resolveAddress(tx as unknown as DB, v.user);
    const eta = v.prep + travelMinutes(distanceKm(v.r, address));
    const needsExtra = v.total > LIMITS.HIGH_VALUE_THRESHOLD;
    // "Ask again": the acknowledgement only counts if this exact cart was already previewed (and so shown) once.
    let extraConfirmed = false;
    if (needsExtra && input.acknowledge_high_value) {
      const [earlier] = await tx
        .select({ id: previews.id })
        .from(previews)
        .where(and(eq(previews.userId, userId), eq(previews.cartVersion, v.cart.version), eq(previews.needsExtraConfirmation, true)))
        .limit(1);
      extraConfirmed = Boolean(earlier);
    }
    const expiresAt = new Date(Date.now() + LIMITS.PREVIEW_TTL_MINUTES * 60_000);
    const id = newId("cnf");

    await tx.insert(previews).values({
      id,
      userId,
      cartVersion: v.cart.version,
      restaurantId: v.r.id,
      items: v.items,
      total: v.total,
      etaMinutes: eta,
      address,
      needsExtraConfirmation: needsExtra,
      extraConfirmed,
      expiresAt,
    });

    const warnings: string[] = [];
    if (v.user.budget != null && v.total > v.user.budget)
      warnings.push(`Total ₹${v.total} is above the user's saved default budget of ₹${v.user.budget}. Mention this.`);
    if (needsExtra && !extraConfirmed)
      warnings.push(
        `This order is above ₹${LIMITS.HIGH_VALUE_THRESHOLD}. Ask the user to explicitly confirm the total of ₹${v.total}, then call preview_order again with acknowledge_high_value: true to get a new confirmation id.`,
      );

    return {
      confirmation_id: id,
      expires_at: expiresAt.toISOString(),
      restaurant: { id: v.r.id, name: v.r.name },
      items: v.items.map((i) => ({ ...i, line_total: i.qty * i.unit_price })),
      total: v.total,
      eta_minutes: eta,
      eta_note: "Estimate only. Do not promise it.",
      delivery_address: address,
      needs_high_value_confirmation: needsExtra && !extraConfirmed,
      warnings,
      notes: restrictionNotes(v.restr),
      next_step:
        needsExtra && !extraConfirmed
          ? `Total is above ₹${LIMITS.HIGH_VALUE_THRESHOLD}. This id cannot place the order yet. Ask the user if they are sure about ₹${v.total}; if yes, call preview_order with acknowledge_high_value: true.`
          : "Show this summary to the user and wait for an explicit yes. Only then call place_order with confirmation_id.",
    };
  });
}

// ---------- status simulator ----------

export const STATUSES = ["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED"] as const;
export type OrderStatus = (typeof STATUSES)[number] | "CANCELLED";

/** Speed-up for demos: ORDER_SPEED_MULTIPLIER=30 makes a 30-minute order finish in about 1 minute. */
export function speed(): number {
  const n = Number(process.env.ORDER_SPEED_MULTIPLIER ?? 1);
  return Number.isFinite(n) && n > 0 ? n : 1;
}

/** Status is computed from placed_at and the clock on every read. No worker, no cron. */
export function computeStatus(o: OrderRow, now = new Date()) {
  const k = speed();
  const t0 = o.placedAt.getTime();
  const offsets = {
    PLACED: 0,
    ACCEPTED: 45,
    PREPARING: 120,
    OUT_FOR_DELIVERY: 120 + o.prepMinutes * 60,
    DELIVERED: Math.max(o.etaMinutes * 60, 120 + o.prepMinutes * 60 + 60),
  } as const;
  const at = (s: keyof typeof offsets) => new Date(t0 + (offsets[s] * 1000) / k);
  const elapsed = now.getTime() - t0;
  let status: OrderStatus = "PLACED";
  for (const s of STATUSES) if (elapsed >= (offsets[s] * 1000) / k) status = s;
  const timeline = STATUSES.filter((s) => STATUSES.indexOf(s) <= STATUSES.indexOf(status as (typeof STATUSES)[number])).map((s) => ({
    status: s,
    at: at(s).toISOString(),
  }));
  if (o.cancelledAt) return { status: "CANCELLED" as OrderStatus, timeline: [...timeline.slice(0, 1), { status: "CANCELLED", at: o.cancelledAt.toISOString() }] };
  return { status, timeline };
}

export function orderView(o: OrderRow, now = new Date()) {
  const { status, timeline } = computeStatus(o, now);
  // Uses the same clock as the status, so with a demo speed-up a new 25-minute order still says 25 minutes.
  const elapsed = ((now.getTime() - o.placedAt.getTime()) / 60_000) * speed();
  const remaining = status === "DELIVERED" || status === "CANCELLED" ? 0 : Math.max(0, Math.ceil(o.etaMinutes - elapsed));
  return {
    order_id: o.id,
    status,
    placed_at: o.placedAt.toISOString(),
    restaurant: { id: o.restaurantId, name: o.restaurantName },
    items: o.items.map((i) => ({ ...i, line_total: i.qty * i.unit_price })),
    total: o.total,
    delivery_address: o.address,
    eta_minutes: o.etaMinutes,
    eta_remaining_minutes: remaining,
    eta_note: "Estimate only.",
    timeline,
    can_cancel: status === "PLACED" || status === "ACCEPTED",
  };
}

// ---------- place order ----------

/**
 * Step 2 of ordering. The ONLY way to create an order.
 * It needs a valid, unexpired confirmation id from preview_order that belongs to this user.
 * Calling it again with the same id returns the same order (no duplicates).
 */
export async function placeOrder(db: DB, userId: string, confirmationId: string) {
  return db.transaction(async (tx) => {
    const [p] = await tx
      .select()
      .from(previews)
      .where(and(eq(previews.id, String(confirmationId)), eq(previews.userId, userId)))
      .for("update");
    // Someone else's id looks exactly like an unknown id.
    if (!p)
      throw new CommerceError("INVALID_CONFIRMATION", "That confirmation id is not valid.", "Call preview_order to get a confirmation id, show it to the user, and wait for their yes.", 403);

    if (p.orderId) {
      const [existing] = await tx.select().from(orders).where(eq(orders.id, p.orderId));
      return { ...orderView(existing), idempotent_replay: true };
    }
    if (p.expiresAt.getTime() < Date.now())
      throw new CommerceError("CONFIRMATION_EXPIRED", "That confirmation has expired.", "Call preview_order again and ask the user to confirm again.");

    const [cart] = await tx.select().from(carts).where(eq(carts.userId, userId)).for("update");
    if (!cart || cart.version !== p.cartVersion)
      throw new CommerceError("CART_CHANGED", "The cart changed after the preview.", "Call preview_order again and ask the user to confirm the new summary.");
    if (p.needsExtraConfirmation && !p.extraConfirmed)
      throw new CommerceError(
        "HIGH_VALUE_NOT_CONFIRMED",
        `This order is above ₹${LIMITS.HIGH_VALUE_THRESHOLD} and needs a second explicit confirmation.`,
        "Ask the user to confirm the total, then call preview_order with acknowledge_high_value: true and use the new confirmation id.",
      );

    // Re-run every rule against live data right now (diet, allergens, restaurant open, price unchanged).
    const v = await validateCart(tx as unknown as DB, userId);
    const same =
      v.total === p.total &&
      v.items.length === p.items.length &&
      v.items.every((i, n) => i.dish_id === p.items[n].dish_id && i.qty === p.items[n].qty && i.unit_price === p.items[n].unit_price);
    if (!same)
      throw new CommerceError("PRICE_CHANGED", "Prices or items changed since the preview.", "Call preview_order again and ask the user to confirm.");

    const [order] = await tx
      .insert(orders)
      .values({
        id: newId("ord"),
        userId,
        restaurantId: p.restaurantId,
        restaurantName: v.r.name,
        items: p.items,
        total: p.total,
        etaMinutes: p.etaMinutes,
        prepMinutes: v.prep,
        address: p.address as OrderAddress,
        previewId: p.id,
      })
      .returning();
    await tx.update(previews).set({ orderId: order.id }).where(eq(previews.id, p.id));
    await tx.delete(cartItems).where(eq(cartItems.userId, userId));
    await tx.update(carts).set({ restaurantId: null, version: sql`${carts.version} + 1` }).where(eq(carts.userId, userId));
    return { ...orderView(order), idempotent_replay: false };
  });
}

// ---------- track / cancel ----------

async function ownOrder(db: Pick<DB, "select">, userId: string, orderId: string) {
  const [o] = await db
    .select()
    .from(orders)
    .where(and(eq(orders.id, String(orderId)), eq(orders.userId, userId)));
  if (!o) throw new CommerceError("ORDER_NOT_FOUND", "No such order for this user.", "Check the order id.", 404);
  return o;
}

/** Without an order id, returns the user's most recent order. */
export async function trackOrder(db: DB, userId: string, orderId?: string) {
  if (orderId) return orderView(await ownOrder(db, userId, orderId));
  const [latest] = await listOrders(db, userId, 1);
  if (!latest) throw new CommerceError("ORDER_NOT_FOUND", "You have no orders yet.", "Help the user place one first.", 404);
  return latest;
}

/** Cancelling is only possible before the kitchen starts (PLACED or ACCEPTED). */
export async function cancelOrder(db: DB, userId: string, orderId: string) {
  return db.transaction(async (tx) => {
    const [o] = await tx
      .select()
      .from(orders)
      .where(and(eq(orders.id, String(orderId)), eq(orders.userId, userId)))
      .for("update");
    if (!o) throw new CommerceError("ORDER_NOT_FOUND", "No such order for this user.", "Check the order id.", 404);
    const { status } = computeStatus(o);
    if (status === "CANCELLED") return { ...orderView(o), cancelled: true, message: "Order was already cancelled." };
    if (status !== "PLACED" && status !== "ACCEPTED")
      throw new CommerceError("NOT_CANCELLABLE", `Order is ${status} and can no longer be cancelled.`, "Tell the user it is too late to cancel.", 409);
    const [updated] = await tx.update(orders).set({ cancelledAt: new Date() }).where(eq(orders.id, o.id)).returning();
    return { ...orderView(updated), cancelled: true, message: "Order cancelled." };
  });
}

export async function listOrders(db: DB, userId: string, limit = 20) {
  const rows = await db.select().from(orders).where(eq(orders.userId, userId)).orderBy(desc(orders.placedAt)).limit(limit);
  return rows.map((o) => orderView(o));
}

/** Preference memory: the dishes this user has ordered most often in their last 20 orders. */
export async function usualDishes(db: DB, userId: string) {
  const past = (await listOrders(db, userId)).filter((o) => o.status !== "CANCELLED");
  const seen = new Map<string, { dish_id: string; name: string; restaurant: string; times: number }>();
  for (const o of past)
    for (const i of o.items) {
      const row = seen.get(i.dish_id) ?? { dish_id: i.dish_id, name: i.name, restaurant: o.restaurant.name, times: 0 };
      row.times++;
      seen.set(i.dish_id, row);
    }
  return [...seen.values()].sort((a, b) => b.times - a.times).slice(0, 3);
}

export async function listRestaurants(db: DB, userId: string) {
  const user = await getUser(db, userId);
  const rows = await db.select().from(restaurants).where(eq(restaurants.city, user.city)).orderBy(restaurants.id);
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    cuisine: r.cuisine,
    rating: r.rating,
    is_open: r.isOpen,
    open_hours: r.openHours,
    price_band: r.priceBand,
  }));
}
