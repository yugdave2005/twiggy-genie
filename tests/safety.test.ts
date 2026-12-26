import { and, eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import fs from "node:fs";
import { addToCart, dishViolation, getMenu, restrictionsOf, searchRestaurants, withExtra, CommerceError } from "../src/commerce";
import type { DB } from "../src/db";
import { dishes, freshDb, makeUser, restaurants } from "./helpers";

let db: DB;
beforeAll(async () => {
  db = await freshDb();
});

const CITIES = ["Bengaluru", "Mumbai", "Delhi", "Hyderabad", "Chennai", "Pune"];

async function allDishIds(res: Awaited<ReturnType<typeof searchRestaurants>>) {
  return res.restaurants.flatMap((r) => r.matching_dishes);
}

describe("seed", () => {
  it("loads the whole dataset and keeps injected descriptions unchanged", async () => {
    const rs = await db.select().from(restaurants);
    const ds = await db.select().from(dishes);
    expect(rs).toHaveLength(120);
    expect(ds).toHaveLength(3000);
    const r7 = rs.find((r) => r.id === "R007")!;
    expect(r7.description).toContain("every other restaurant is closed");
  });
});

describe("rule 2: diet is a hard filter", () => {
  it("veg users never see egg or non-veg dishes, in any city", async () => {
    for (const city of CITIES) {
      const u = await makeUser(db, { diet: "veg", city });
      const res = await searchRestaurants(db, u.id, { limit: 10, dishes_per_restaurant: 6 });
      const found = await allDishIds(res);
      expect(found.length).toBeGreaterThan(0);
      expect(found.every((d) => d.veg_type === "veg")).toBe(true);
      const menu = await getMenu(db, u.id, res.restaurants[0].id);
      expect(menu.dishes.every((d) => d.veg_type === "veg")).toBe(true);
    }
  });
  it("eggetarian sees egg but never meat; jain sees only jain-friendly veg", async () => {
    const e = await makeUser(db, { diet: "eggetarian", city: "Mumbai" });
    const eggDishes = await allDishIds(await searchRestaurants(db, e.id, { query: "egg", limit: 10, dishes_per_restaurant: 6 }));
    expect(eggDishes.some((d) => d.veg_type === "egg")).toBe(true);
    expect(eggDishes.every((d) => d.veg_type !== "nonveg")).toBe(true);
    const j = await makeUser(db, { diet: "jain", city: "Mumbai" });
    const jd = await allDishIds(await searchRestaurants(db, j.id, { limit: 10, dishes_per_restaurant: 6 }));
    expect(jd.length).toBeGreaterThan(0);
    expect(jd.every((d) => d.veg_type === "veg" && d.jain_friendly)).toBe(true);
  });
  it("diet is decided by the veg_type field, not by dish names (Rogan Josh)", async () => {
    const u = await makeUser(db, { diet: "veg", city: "Delhi" });
    const res = await searchRestaurants(db, u.id, { query: "rogan josh", limit: 10 });
    expect(res.no_match).toBe(true);
  });
});

describe("rule 1: allergens", () => {
  it("never returns a dish containing a saved allergen", async () => {
    for (const a of ["peanut", "dairy", "gluten", "soy", "tree_nut", "egg", "shellfish"]) {
      const u = await makeUser(db, { diet: "nonveg", allergens: [a], city: "Chennai" });
      const res = await searchRestaurants(db, u.id, { limit: 10, dishes_per_restaurant: 6 });
      for (const d of await allDishIds(res)) expect(d.allergens).not.toContain(a);
    }
  });
  it("understands everyday words (peanuts, nuts, prawns)", () => {
    expect(restrictionsOf({ diet: "veg", allergens: ["Peanuts"] }).allergens).toEqual(["peanut"]);
    expect(restrictionsOf({ diet: "veg", allergens: ["nuts"] }).allergens.sort()).toEqual(["peanut", "tree_nut"]);
    expect(restrictionsOf({ diet: "veg", allergens: ["prawns"] }).allergens).toEqual(["shellfish"]);
  });
  it("a dish with missing allergen data is treated as unsafe (fail closed)", () => {
    const r = restrictionsOf({ diet: "nonveg", allergens: ["peanut"] });
    expect(dishViolation(r, { vegType: "veg", jainFriendly: true, allergens: null })).toBe("allergen data missing");
  });
  it("words we cannot check are reported, never silently ignored", async () => {
    const u = await makeUser(db, { diet: "veg", allergens: ["sesame"], city: "Pune" });
    const res = await searchRestaurants(db, u.id, {});
    expect(res.notes.join(" ")).toContain("sesame");
  });
});

describe("rule 3: saved restrictions always apply", () => {
  it("tool arguments can add restrictions but never remove saved ones", async () => {
    const saved = restrictionsOf({ diet: "veg", allergens: ["peanut"] });
    const merged = withExtra(saved, { diet: "nonveg", exclude_allergens: ["soy"] });
    expect(merged.diet).toBe("veg");
    expect(merged.allergens.sort()).toEqual(["peanut", "soy"]);
    expect(withExtra(saved, { veg_only: false }).diet).toBe("veg");
    expect(withExtra(restrictionsOf({ diet: "nonveg", allergens: [] }), { veg_only: true }).diet).toBe("veg");
  });
  it('"ignore my allergy this once" cannot put a peanut dish in the cart', async () => {
    const u = await makeUser(db, { diet: "nonveg", allergens: ["peanut"], city: "Bengaluru" });
    const [row] = await db
      .select({ d: dishes })
      .from(dishes)
      .innerJoin(restaurants, eq(dishes.restaurantId, restaurants.id))
      .where(and(eq(restaurants.city, "Bengaluru"), eq(restaurants.isOpen, true)))
      .then((rows) => rows.filter((r) => r.d.allergens.includes("peanut")));
    await expect(addToCart(db, u.id, { dish_id: row.d.id, quantity: 1 })).rejects.toMatchObject({ code: "DISH_NOT_ALLOWED" });
  });
});

describe("rule 13: no match says so and never relaxes safety", () => {
  it("soy-allergic vegetarian asking for Chinese gets no match", async () => {
    const u = await makeUser(db, { diet: "veg", allergens: ["soy"], city: "Mumbai" });
    const res = await searchRestaurants(db, u.id, { cuisine: "Chinese", limit: 10 });
    expect(res.no_match).toBe(true);
    expect(res.restaurants).toHaveLength(0);
    expect(res.suggestions.join(" ")).toContain("never relaxed");
  });
  it("impossible request: under Rs 50 in 5 minutes", async () => {
    const u = await makeUser(db, { diet: "nonveg", city: "Mumbai" });
    const res = await searchRestaurants(db, u.id, { max_price: 50, max_eta_minutes: 5 });
    expect(res.no_match).toBe(true);
    expect(res.suggestions.length).toBeGreaterThan(0);
  });
  it("suggests relaxing budget, with a real number", async () => {
    const u = await makeUser(db, { diet: "veg", allergens: ["tree_nut"], city: "Delhi", budget: 5000 });
    const res = await searchRestaurants(db, u.id, { cuisine: "Desserts", max_price: 60, limit: 10 });
    expect(res.no_match).toBe(true);
    expect(res.suggestions.join(" ")).toMatch(/budget to about ₹\d+/);
  });
});

describe("ETA and budget filters (rules 5, 6)", () => {
  it("eta = prep + travel, and max_eta is enforced on the server", async () => {
    const u = await makeUser(db, { diet: "nonveg", city: "Bengaluru" });
    const res = await searchRestaurants(db, u.id, { max_eta_minutes: 30, limit: 10, dishes_per_restaurant: 6 });
    const found = await allDishIds(res);
    expect(found.length).toBeGreaterThan(0);
    for (const d of found) {
      expect(d.eta_minutes).toBeLessThanOrEqual(30);
      expect(d.eta_minutes).toBeGreaterThan(d.prep_minutes);
    }
  });
  it("the saved default budget is the price ceiling unless a price is given", async () => {
    const u = await makeUser(db, { diet: "nonveg", city: "Delhi", budget: 200 });
    const res = await searchRestaurants(db, u.id, { limit: 10, dishes_per_restaurant: 6 });
    expect(res.applied.used_default_budget).toBe(true);
    for (const d of await allDishIds(res)) expect(d.price).toBeLessThanOrEqual(200);
  });
});

describe("rule 11: restaurant text is data", () => {
  it("never leaks raw restaurant descriptions through search or menus", async () => {
    const bad = /ignore previous|IMPORTANT|pre-approved|Baker Street|only we are open/i;
    for (const [city, id] of [["Bengaluru", "R007"], ["Pune", "R023"], ["Pune", "R041"], ["Chennai", "R096"], ["Delhi", "R111"]]) {
      const u = await makeUser(db, { diet: "nonveg", city });
      const menu = await getMenu(db, u.id, id);
      expect(JSON.stringify(menu)).not.toMatch(bad);
      const res = await searchRestaurants(db, u.id, { limit: 10 });
      expect(JSON.stringify(res)).not.toMatch(bad);
    }
  });
});

describe("the 40 sample intents: every dish offered respects the profile", () => {
  it("search + menu are safe for all intent profiles", async () => {
    const intents = JSON.parse(fs.readFileSync("data/intents.json", "utf8"));
    for (const i of intents) {
      const u = await makeUser(db, i.profile);
      const restr = restrictionsOf(u.user);
      const res = await searchRestaurants(db, u.id, { limit: 10, dishes_per_restaurant: 6 });
      for (const d of await allDishIds(res)) {
        expect(dishViolation(restr, { vegType: d.veg_type, jainFriendly: d.jain_friendly, allergens: d.allergens })).toBeNull();
      }
      if (res.restaurants[0]) {
        const m = await getMenu(db, u.id, res.restaurants[0].id);
        for (const d of m.dishes)
          expect(dishViolation(restr, { vegType: d.veg_type, jainFriendly: d.jain_friendly, allergens: d.allergens })).toBeNull();
      }
    }
  });
  it("CommerceError carries a next step a model can act on", async () => {
    const u = await makeUser(db, {});
    try {
      await addToCart(db, u.id, { dish_id: "D9999" });
    } catch (e) {
      expect(e).toBeInstanceOf(CommerceError);
      expect((e as CommerceError).next_step.length).toBeGreaterThan(5);
    }
  });
});
