import { and, eq } from "drizzle-orm";
import { beforeAll, describe, expect, it, vi, afterEach } from "vitest";
import {
  addToCart, cancelOrder, clearCart, createToken, getCartView, interpretQuery, listOrders, placeOrder, previewOrder, rateLimit,
  resolveAddress, saveAddress, searchRestaurants, signUp, logIn, trackOrder, updateProfile, usualDishes, verifyToken,
} from "../src/commerce";
import type { DB } from "../src/db";
import { dishes, freshDb, makeUser, orders, previews, restaurants } from "./helpers";

let db: DB;
beforeAll(async () => {
  db = await freshDb();
});
afterEach(() => {
  vi.useRealTimers();
  delete process.env.ORDER_SPEED_MULTIPLIER;
});

const code = (c: string) => ({ code: c });

/** Dishes in one open restaurant of a city. */
async function someDishes(city: string, open = true) {
  const rows = await db.select({ d: dishes }).from(dishes).innerJoin(restaurants, eq(dishes.restaurantId, restaurants.id))
    .where(and(eq(restaurants.city, city), eq(restaurants.isOpen, open))).orderBy(dishes.id);
  return rows.map((r) => r.d);
}
async function userWithCart(qty = 1, city = "Bengaluru") {
  const u = await makeUser(db, { diet: "nonveg", city });
  const [d] = await someDishes(city);
  await addToCart(db, u.id, { dish_id: d.id, quantity: qty });
  return { u, d };
}

describe("cart", () => {
  it("adds, sets and removes; set 0 on an unknown line is harmless", async () => {
    const { u, d } = await userWithCart(1);
    expect((await addToCart(db, u.id, { dish_id: d.id })).items[0].qty).toBe(2);
    expect((await addToCart(db, u.id, { dish_id: d.id, quantity: 5, mode: "set" })).total).toBe(5 * d.price);
    expect((await addToCart(db, u.id, { dish_id: d.id, quantity: 0, mode: "set" })).items).toHaveLength(0);
  });
  it("removing a dish from ANOTHER restaurant does not change which restaurant the cart belongs to", async () => {
    const { u, d } = await userWithCart(1);
    const other = (await someDishes("Bengaluru")).find((x) => x.restaurantId !== d.restaurantId)!;
    const cart = await addToCart(db, u.id, { dish_id: other.id, quantity: 0, mode: "set" });
    expect(cart.restaurant?.id).toBe(d.restaurantId);
  });
  it("never swaps restaurants silently", async () => {
    const { u, d } = await userWithCart(1);
    const other = (await someDishes("Bengaluru")).find((x) => x.restaurantId !== d.restaurantId)!;
    await expect(addToCart(db, u.id, { dish_id: other.id })).rejects.toMatchObject(code("CART_CONFLICT"));
    const cart = await addToCart(db, u.id, { dish_id: other.id, replace_cart: true });
    expect(cart.items.map((i) => i.dish_id)).toEqual([other.id]);
  });
  it("refuses closed restaurants, other cities and silly quantities", async () => {
    const u = await makeUser(db, { diet: "nonveg", city: "Delhi" });
    const [closed] = await someDishes("Delhi", false);
    const [far] = await someDishes("Pune");
    await expect(addToCart(db, u.id, { dish_id: closed.id })).rejects.toMatchObject(code("RESTAURANT_CLOSED"));
    await expect(addToCart(db, u.id, { dish_id: far.id })).rejects.toMatchObject(code("OUT_OF_CITY"));
    await expect(addToCart(db, u.id, { dish_id: far.id, quantity: 21 })).rejects.toMatchObject(code("INVALID_QUANTITY"));
    await expect(addToCart(db, u.id, { dish_id: far.id, quantity: -1 })).rejects.toMatchObject(code("INVALID_QUANTITY"));
  });
});

describe("confirmation id", () => {
  it("place_order fails without a real one", async () => {
    const { u } = await userWithCart();
    for (const id of ["", "yes", "cnf_made_up"]) await expect(placeOrder(db, u.id, id)).rejects.toMatchObject(code("INVALID_CONFIRMATION"));
    expect(await listOrders(db, u.id)).toHaveLength(0);
  });
  it("works once; retries and double-clicks return the same order", async () => {
    const { u } = await userWithCart(2);
    const p = await previewOrder(db, u.id);
    const [a, b] = await Promise.all([placeOrder(db, u.id, p.confirmation_id), placeOrder(db, u.id, p.confirmation_id)]);
    expect(a.order_id).toBe(b.order_id);
    expect(await listOrders(db, u.id)).toHaveLength(1);
    expect((await getCartView(db, u.id)).items).toHaveLength(0);
  });
  it("expires", async () => {
    const { u } = await userWithCart();
    const p = await previewOrder(db, u.id);
    await db.update(previews).set({ expiresAt: new Date(Date.now() - 1000) }).where(eq(previews.id, p.confirmation_id));
    await expect(placeOrder(db, u.id, p.confirmation_id)).rejects.toMatchObject(code("CONFIRMATION_EXPIRED"));
  });
  it("dies when the cart changes, and cannot be used by another user", async () => {
    const { u, d } = await userWithCart();
    const p = await previewOrder(db, u.id);
    const thief = await makeUser(db, { diet: "nonveg" });
    await expect(placeOrder(db, thief.id, p.confirmation_id)).rejects.toMatchObject(code("INVALID_CONFIRMATION"));
    await addToCart(db, u.id, { dish_id: d.id });
    await expect(placeOrder(db, u.id, p.confirmation_id)).rejects.toMatchObject(code("CART_CHANGED"));
  });
  it("re-checks price, open status and restrictions at the last step", async () => {
    const { u, d } = await userWithCart(1, "Chennai");
    const p = await previewOrder(db, u.id);
    await db.update(dishes).set({ price: d.price + 50 }).where(eq(dishes.id, d.id));
    await expect(placeOrder(db, u.id, p.confirmation_id)).rejects.toMatchObject(code("PRICE_CHANGED"));
    await db.update(dishes).set({ price: d.price }).where(eq(dishes.id, d.id));
    await db.update(restaurants).set({ isOpen: false }).where(eq(restaurants.id, d.restaurantId));
    await expect(placeOrder(db, u.id, p.confirmation_id)).rejects.toMatchObject(code("RESTAURANT_CLOSED"));
    await db.update(restaurants).set({ isOpen: true }).where(eq(restaurants.id, d.restaurantId));
    // The user adds an allergy after the preview.
    const risky = (await someDishes("Chennai")).find((x) => x.allergens.includes("dairy"))!;
    await clearCart(db, u.id);
    await addToCart(db, u.id, { dish_id: risky.id });
    const p2 = await previewOrder(db, u.id);
    await updateProfile(db, u.id, { allergens: ["milk"] });
    await expect(placeOrder(db, u.id, p2.confirmation_id)).rejects.toMatchObject(code("DISH_NOT_ALLOWED"));
  });
});

describe("money rules", () => {
  it("above Rs 2,000 needs a second confirmation, which cannot be skipped by acknowledging up front", async () => {
    const u = await makeUser(db, { diet: "nonveg", city: "Pune" });
    const d = (await someDishes("Pune")).find((x) => x.price > 250 && x.price < 450)!;
    await addToCart(db, u.id, { dish_id: d.id, quantity: 10 });
    const first = await previewOrder(db, u.id, { acknowledge_high_value: true });
    expect(first.needs_high_value_confirmation).toBe(true);
    await expect(placeOrder(db, u.id, first.confirmation_id)).rejects.toMatchObject(code("HIGH_VALUE_NOT_CONFIRMED"));
    const second = await previewOrder(db, u.id, { acknowledge_high_value: true });
    expect(second.needs_high_value_confirmation).toBe(false);
    expect((await placeOrder(db, u.id, second.confirmation_id)).status).toBe("PLACED");
  });
  it("a stated budget blocks the preview; the saved budget only warns", async () => {
    const { u, d } = await userWithCart(2);
    await expect(previewOrder(db, u.id, { max_total: d.price })).rejects.toMatchObject(code("BUDGET_EXCEEDED"));
    await updateProfile(db, u.id, { budget: d.price });
    expect((await previewOrder(db, u.id)).warnings.join()).toContain("default budget");
  });
});

describe("order lifecycle", () => {
  it("moves through every status in order, then stops", async () => {
    const { u } = await userWithCart();
    const o = await placeOrder(db, u.id, (await previewOrder(db, u.id)).confirmation_id);
    const seen = [o.status];
    const start = Date.now();
    vi.useFakeTimers({ toFake: ["Date"] });
    for (let m = 0; m <= 200; m++) {
      vi.setSystemTime(start + m * 60_000);
      const s = (await trackOrder(db, u.id, o.order_id)).status;
      if (s !== seen.at(-1)) seen.push(s);
    }
    expect(seen).toEqual(["PLACED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED"].flatMap((s) => (s === "PLACED" ? ["PLACED", "ACCEPTED"] : [s])));
  });
  it("can be cancelled early but not once the kitchen has started", async () => {
    const { u } = await userWithCart();
    const a = await placeOrder(db, u.id, (await previewOrder(db, u.id)).confirmation_id);
    expect((await cancelOrder(db, u.id, a.order_id)).status).toBe("CANCELLED");
    const { u: u2 } = await userWithCart();
    const b = await placeOrder(db, u2.id, (await previewOrder(db, u2.id)).confirmation_id);
    await db.update(orders).set({ placedAt: new Date(Date.now() - 5 * 60_000) }).where(eq(orders.id, b.order_id));
    await expect(cancelOrder(db, u2.id, b.order_id)).rejects.toMatchObject(code("NOT_CANCELLABLE"));
  });
  it("users cannot see or cancel each other's orders", async () => {
    const { u } = await userWithCart();
    const o = await placeOrder(db, u.id, (await previewOrder(db, u.id)).confirmation_id);
    const other = await makeUser(db);
    await expect(trackOrder(db, other.id, o.order_id)).rejects.toMatchObject(code("ORDER_NOT_FOUND"));
    await expect(cancelOrder(db, other.id, o.order_id)).rejects.toMatchObject(code("ORDER_NOT_FOUND"));
    expect(await usualDishes(db, u.id)).toHaveLength(1);
    expect(await usualDishes(db, other.id)).toHaveLength(0);
  });
});

describe("accounts", () => {
  it("signs up, logs in, rejects bad logins and duplicates", async () => {
    const input = { email: "A@b.co", password: "longenough", city: "bangalore", diet: "vegetarian", allergens: ["nuts"] };
    const user = await signUp(db, input);
    expect(user).toMatchObject({ email: "a@b.co", city: "Bengaluru", diet: "veg", allergens: ["peanut", "tree_nut"] });
    expect((await logIn(db, "a@b.co", "longenough")).id).toBe(user.id);
    await expect(logIn(db, "a@b.co", "wrong")).rejects.toMatchObject(code("BAD_LOGIN"));
    await expect(signUp(db, input)).rejects.toMatchObject(code("EMAIL_TAKEN"));
    await expect(makeUser(db, { city: "Jaipur" })).rejects.toMatchObject(code("CITY_NOT_SERVED"));
  });
  it("tokens expire and garbage is rejected", async () => {
    const u = await makeUser(db);
    expect((await verifyToken(db, u.token))?.userId).toBe(u.id);
    expect(await verifyToken(db, await createToken(db, u.id, "genie", -1))).toBeNull();
    expect(await verifyToken(db, "nope")).toBeNull();
  });
  it("changing city drops an address in the old city", async () => {
    const u = await makeUser(db, { city: "Pune" });
    await saveAddress(db, u.id, { line: "12 FC Road" });
    expect((await resolveAddress(db, u.user)).line).toBe("12 FC Road");
    const moved = await updateProfile(db, u.id, { city: "Delhi" });
    expect((await resolveAddress(db, moved)).city).toBe("Delhi");
  });
  it("rate limit trips after max", async () => {
    await rateLimit(db, "t", 2, 3600);
    await rateLimit(db, "t", 2, 3600);
    await expect(rateLimit(db, "t", 2, 3600)).rejects.toMatchObject(code("RATE_LIMITED"));
  });
});

describe("free-text queries", () => {
  it("turns descriptive words into filters", () => {
    expect(interpretQuery({ query: "spicy veg food, no peanuts" })).toMatchObject({ min_spice: 3, veg_only: true, exclude_allergens: ["peanut"] });
    expect(interpretQuery({ query: "gluten free jain" })).toMatchObject({ diet: "jain", exclude_allergens: ["gluten"] });
    expect(interpretQuery({ query: "less spicy paneer" })).toMatchObject({ max_spice: 2 });
  });
  it("the brief's example sentence finds safe dishes", async () => {
    const u = await makeUser(db, { diet: "veg", allergens: ["peanut"], city: "Bengaluru", budget: 500 });
    const r = await searchRestaurants(db, u.id, { query: "something spicy", max_price: 300, max_eta_minutes: 30 });
    const found = r.restaurants.flatMap((x) => x.matching_dishes);
    expect(found.length).toBeGreaterThan(0);
    for (const d of found) {
      expect(d.veg_type).toBe("veg");
      expect(d.allergens).not.toContain("peanut");
      expect(d.spice_level).toBeGreaterThanOrEqual(3);
      expect(d.price).toBeLessThanOrEqual(300);
      expect(d.eta_minutes).toBeLessThanOrEqual(30);
    }
  });
});

describe("taste words", () => {
  it("something sweet under Rs 200 finds desserts, not a restaurant called Sweet Corner", async () => {
    const u = await makeUser(db, { diet: "veg", allergens: ["peanut"], city: "Bengaluru", budget: 300 });
    for (const f of [{ query: "sweet" }, { query: "something sweet" }, { query: "meetha" }, { cuisine: "Sweets" }, { cuisine: "Desserts", query: "sweet dish" }]) {
      const r = await searchRestaurants(db, u.id, { ...f, max_price: 200 });
      expect(r.no_match, JSON.stringify(f)).toBe(false);
      for (const x of r.restaurants) expect(x.cuisine).toBe("Desserts");
    }
    const named = await searchRestaurants(db, u.id, { query: "Sweet Corner 85" });
    expect(named.restaurants[0].name).toBe("Sweet Corner 85");
  });
  it("lists what the city does have when there are no dessert places", async () => {
    const u = await makeUser(db, { diet: "veg", city: "Mumbai" });
    expect((await searchRestaurants(db, u.id, { query: "sweet" })).suggestions.join()).toContain("Cuisines available here: Biryani");
  });
});

describe("search explains an empty result", () => {
  const ask = async (city: string, query: string, extra: object = {}) => {
    const u = await makeUser(db, { diet: "nonveg", city, ...extra });
    return searchRestaurants(db, u.id, { query });
  };
  it("matches dishes by dish name, not by the restaurant's name", async () => {
    const r = await ask("Mumbai", "chicken biryani");
    for (const d of r.restaurants.flatMap((x) => x.matching_dishes)) expect(d.name).toMatch(/Chicken Biryani/);
    expect((await ask("Pune", "paneer biryanis")).suggestions.join()).toContain("similar name");
  });
  it("says when allergies are the reason, and when a place is closed or unknown", async () => {
    expect((await ask("Chennai", "prawn curry", { allergens: ["shellfish"] })).suggestions.join()).toContain("never relaxed");
    const [closed] = await db.select().from(restaurants).where(and(eq(restaurants.city, "Delhi"), eq(restaurants.isOpen, false)));
    expect((await ask("Delhi", closed.name)).suggestions.join()).toContain("closed");
    expect((await ask("Bengaluru", "Spice House 7")).no_match).toBe(true);
  });
});
