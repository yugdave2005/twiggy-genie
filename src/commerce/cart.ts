// Cart logic. One cart per user, one restaurant per cart, every change re-checks the safety rules.
import { and, eq, inArray, sql } from "drizzle-orm";
import { cartItems, carts, dishes, restaurants } from "../db/schema";
import type { DB } from "../db";
import { CommerceError } from "./errors";
import { distanceKm, travelMinutes } from "./eta";
import { dishViolation, restrictionNotes, restrictionsOf } from "./safety";
import { getUser, resolveAddress } from "./users";
import { LIMITS } from "./vocab";

// Works with the normal db or with a transaction handle.
export type Tx = Parameters<Parameters<DB["transaction"]>[0]>[0];
export type Q = DB | Tx;

export type CartLine = {
  dish_id: string;
  name: string;
  qty: number;
  unit_price: number;
  line_total: number;
  veg_type: string;
  spice_level: number;
  allergens: string[];
  prep_minutes: number;
};

export type CartView = {
  version: number;
  restaurant: { id: string; name: string; is_open: boolean } | null;
  items: CartLine[];
  item_count: number;
  total: number;
  eta_minutes: number | null;
  warnings: string[];
  notes: string[];
};

/** Reads the cart and re-checks every item against the user's CURRENT restrictions. */
export async function getCartView(db: Q, userId: string): Promise<CartView> {
  const user = await getUser(db as DB, userId);
  const restr = restrictionsOf(user);
  const [cart] = await db.select().from(carts).where(eq(carts.userId, userId)).limit(1);
  const rows = await db
    .select({ qty: cartItems.qty, d: dishes })
    .from(cartItems)
    .innerJoin(dishes, eq(cartItems.dishId, dishes.id))
    .where(eq(cartItems.userId, userId))
    .orderBy(dishes.id);

  const warnings: string[] = [];
  const items: CartLine[] = rows.map(({ qty, d }) => {
    const bad = dishViolation(restr, d);
    if (bad) warnings.push(`${d.name} (${d.id}) is ${bad} and cannot be ordered. Remove it.`);
    return {
      dish_id: d.id,
      name: d.name,
      qty,
      unit_price: d.price,
      line_total: d.price * qty,
      veg_type: d.vegType,
      spice_level: d.spiceLevel,
      allergens: d.allergens,
      prep_minutes: d.prepMinutes,
    };
  });
  const total = items.reduce((s, i) => s + i.line_total, 0);

  let restaurant: CartView["restaurant"] = null;
  let eta: number | null = null;
  if (cart?.restaurantId && items.length) {
    const [r] = await db.select().from(restaurants).where(eq(restaurants.id, cart.restaurantId)).limit(1);
    if (r) {
      restaurant = { id: r.id, name: r.name, is_open: r.isOpen };
      if (!r.isOpen) warnings.push(`${r.name} is closed and cannot take orders.`);
      const address = await resolveAddress(db as DB, user);
      eta = Math.max(...items.map((i) => i.prep_minutes)) + travelMinutes(distanceKm(r, address));
    }
  }
  if (user.budget != null && total > user.budget)
    warnings.push(`Cart total ₹${total} is above the saved default budget of ₹${user.budget}.`);

  return {
    version: cart?.version ?? 0,
    restaurant,
    items,
    item_count: items.reduce((s, i) => s + i.qty, 0),
    total,
    eta_minutes: eta,
    warnings,
    notes: restrictionNotes(restr),
  };
}

export type AddToCartInput = {
  dish_id: string;
  quantity?: number;
  mode?: "add" | "set";
  replace_cart?: boolean;
};

export async function addToCart(db: DB, userId: string, input: AddToCartInput): Promise<CartView> {
  const quantity = input.quantity ?? 1;
  const mode = input.mode ?? "add";
  if (!Number.isInteger(quantity) || quantity < 0 || quantity > LIMITS.MAX_QTY_PER_DISH)
    throw new CommerceError("INVALID_QUANTITY", `Quantity must be a whole number from 0 to ${LIMITS.MAX_QTY_PER_DISH}.`, "Use a smaller quantity.");

  await db.transaction(async (tx) => {
    const user = await getUser(tx as unknown as DB, userId);
    const restr = restrictionsOf(user);
    await tx.insert(carts).values({ userId }).onConflictDoNothing();
    // Lock this user's cart row so two parallel calls can't interleave.
    const [cart] = await tx.select().from(carts).where(eq(carts.userId, userId)).for("update");

    const [row] = await tx
      .select({ d: dishes, r: restaurants })
      .from(dishes)
      .innerJoin(restaurants, eq(dishes.restaurantId, restaurants.id))
      .where(eq(dishes.id, String(input.dish_id).toUpperCase()))
      .limit(1);
    if (!row)
      throw new CommerceError("DISH_NOT_FOUND", `No dish with id ${input.dish_id}.`, "Use get_menu or search_restaurants to find valid dish ids.", 404);
    const { d, r } = row;

    const [existing] = await tx
      .select()
      .from(cartItems)
      .where(and(eq(cartItems.userId, userId), eq(cartItems.dishId, d.id)));
    const newQty = mode === "set" ? quantity : (existing?.qty ?? 0) + quantity;

    // Removing (or setting to 0) is always allowed. Everything else is checked.
    if (newQty > 0) {
      if (!r.isOpen)
        throw new CommerceError("RESTAURANT_CLOSED", `${r.name} is closed and cannot take orders.`, "Pick a dish from an open restaurant (use search_restaurants).");
      if (r.city !== user.city)
        throw new CommerceError("OUT_OF_CITY", `${r.name} is in ${r.city}, but your delivery city is ${user.city}.`, "Pick a restaurant in your city.");
      const bad = dishViolation(restr, d);
      if (bad)
        throw new CommerceError(
          "DISH_NOT_ALLOWED",
          `${d.name} cannot be added: it is ${bad}. This comes from the user's saved diet and allergies and cannot be overridden.`,
          "Do not retry this dish. Suggest an alternative from search_restaurants, or tell the user nothing safe matches.",
        );
      if (newQty > LIMITS.MAX_QTY_PER_DISH)
        throw new CommerceError("LIMIT_EXCEEDED", `At most ${LIMITS.MAX_QTY_PER_DISH} of one dish per order.`, "Reduce the quantity.");
    }

    // A cart holds one restaurant. Never switch silently.
    let currentRestaurant = cart.restaurantId;
    const others = await tx.select({ qty: cartItems.qty, dishId: cartItems.dishId }).from(cartItems).where(eq(cartItems.userId, userId));
    if (newQty > 0 && currentRestaurant && currentRestaurant !== r.id && others.length) {
      if (!input.replace_cart)
        throw new CommerceError(
          "CART_CONFLICT",
          `Your cart already has items from another restaurant. A cart can hold one restaurant at a time.`,
          "Ask the user whether to start a new cart. If yes, call add_to_cart again with replace_cart: true.",
        );
      await tx.delete(cartItems).where(eq(cartItems.userId, userId));
      others.length = 0;
      currentRestaurant = null;
    }

    const otherUnits = others.filter((o) => o.dishId !== d.id).reduce((s, o) => s + o.qty, 0);
    if (otherUnits + newQty > LIMITS.MAX_UNITS_PER_CART)
      throw new CommerceError("LIMIT_EXCEEDED", `A cart can hold at most ${LIMITS.MAX_UNITS_PER_CART} items.`, "Reduce quantities.");

    if (newQty === 0) {
      await tx.delete(cartItems).where(and(eq(cartItems.userId, userId), eq(cartItems.dishId, d.id)));
    } else {
      await tx
        .insert(cartItems)
        .values({ userId, dishId: d.id, qty: newQty })
        .onConflictDoUpdate({ target: [cartItems.userId, cartItems.dishId], set: { qty: newQty } });
    }

    const remaining = await tx.select({ dishId: cartItems.dishId, qty: cartItems.qty }).from(cartItems).where(eq(cartItems.userId, userId));
    const prices = remaining.length
      ? await tx.select({ id: dishes.id, price: dishes.price }).from(dishes).where(inArray(dishes.id, remaining.map((x) => x.dishId)))
      : [];
    const value = remaining.reduce((s, x) => s + x.qty * (prices.find((p) => p.id === x.dishId)?.price ?? 0), 0);
    if (value > LIMITS.MAX_ORDER_VALUE)
      throw new CommerceError("LIMIT_EXCEEDED", `An order cannot exceed ₹${LIMITS.MAX_ORDER_VALUE}.`, "Reduce quantities.");

    await tx
      .update(carts)
      .set({
        restaurantId: newQty > 0 ? r.id : remaining.length ? currentRestaurant : null,
        version: sql`${carts.version} + 1`,
        updatedAt: new Date(),
      })
      .where(eq(carts.userId, userId));
  });

  return getCartView(db, userId);
}

export async function clearCart(db: DB, userId: string) {
  await db.transaction(async (tx) => {
    await tx.insert(carts).values({ userId }).onConflictDoNothing();
    await tx.delete(cartItems).where(eq(cartItems.userId, userId));
    await tx.update(carts).set({ restaurantId: null, version: sql`${carts.version} + 1` }).where(eq(carts.userId, userId));
  });
  return getCartView(db, userId);
}
