// Restaurant search and menus. Diet, allergen, budget and ETA filters are all applied here, on the server.
import { and, asc, eq } from "drizzle-orm";
import { dishes, restaurants } from "../db/schema";
import type { DB } from "../db";
import { CommerceError } from "./errors";
import { distanceKm, travelMinutes } from "./eta";
import { dishViolation, restrictionNotes, restrictionsOf, withExtra, type Restrictions } from "./safety";
import { getUser, resolveAddress } from "./users";
import { normalizeAllergens } from "./vocab";

type DishRow = typeof dishes.$inferSelect;
type RestaurantRow = typeof restaurants.$inferSelect;

export type DishView = {
  id: string;
  name: string;
  price: number;
  veg_type: string;
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[];
  prep_minutes: number;
  eta_minutes: number;
  rating: number;
};

export function dishView(d: DishRow, eta: number): DishView {
  return {
    id: d.id,
    name: d.name,
    price: d.price,
    veg_type: d.vegType,
    jain_friendly: d.jainFriendly,
    spice_level: d.spiceLevel,
    allergens: d.allergens,
    prep_minutes: d.prepMinutes,
    eta_minutes: eta,
    rating: d.rating,
  };
}

export type SearchFilters = {
  query?: string;
  cuisine?: string;
  veg_only?: boolean;
  diet?: string;
  max_price?: number;
  min_rating?: number;
  max_eta_minutes?: number;
  min_spice?: number;
  max_spice?: number;
  exclude_allergens?: string[];
  limit?: number;
  dishes_per_restaurant?: number;
};

const STOP = new Set(["a", "an", "the", "some", "something", "for", "me", "i", "want", "get", "order", "please", "food", "and", "with", "of", "dish", "dishes", "meal", "lunch", "dinner", "breakfast", "light", "good", "nice", "best", "tasty", "cheap"]);

// Everyday words -> the catalogue's cuisine. Without this, "sweet" matched the NAME of "Sweet Corner 85", a dosa place.
const CUISINE_WORDS: [RegExp, string][] = [
  [/\b(?:sweets?|desserts?|meetha|mitha|mithai)\b(?!\s+(?:co|corner|express|house|junction|kitchen|point)\b)/gi, "Desserts"],
  [/\b(?:snacks?|chatpata)\b/gi, "Street Food"],
  [/\bhealthy\b/gi, "Healthy"],
];
const cuisineFor = (text: string) => CUISINE_WORDS.find(([words]) => text.search(words) >= 0)?.[1];

/**
 * Assistants often put everything in `query` ("spicy veg food, no peanuts"). Words that are really filters
 * become filters here. They only ever ADD a restriction, so misreading one can't make a result less safe.
 */
export function interpretQuery(f: SearchFilters): SearchFilters {
  if (f.cuisine) f = { ...f, cuisine: cuisineFor(f.cuisine) ?? f.cuisine };
  if (!f.query) return f;
  const out = { ...f, exclude_allergens: [...(f.exclude_allergens ?? [])] };
  let q = f.query.toLowerCase();
  const avoid = (word: string) => {
    const { known } = normalizeAllergens([word]);
    out.exclude_allergens.push(...known);
    return known.length > 0;
  };
  q = q.replace(/\b(?:no|without)\s+([a-z]+)/g, (all, w) => (avoid(w) ? " " : all));
  q = q.replace(/\b([a-z]+)[\s-]free\b/g, (all, w) => (avoid(w) ? " " : all));
  q = q.replace(/\b(?:less|not|non)[\s-](?:too\s)?spicy\b|\bmild\b/g, () => ((out.max_spice ??= 2), " "));
  q = q.replace(/\b(?:spicy|teekha|tikha)\b/g, () => ((out.min_spice ??= 3), " "));
  q = q.replace(/\bjain\b/g, () => ((out.diet = "jain"), " "));
  // "non-veg" is not a filter: a non-veg user may still be happy with any dish.
  q = q.replace(/\bnon[\s-]?veg(?:etarian)?\b/g, " ");
  q = q.replace(/\bveg(?:etarian)?\b/g, () => ((out.veg_only = true), " "));
  const cuisine = cuisineFor(q);
  if (cuisine) {
    out.cuisine ??= cuisine;
    for (const [words] of CUISINE_WORDS) q = q.replace(words, " ");
  }
  out.query = q;
  return out;
}

const words = (query: string | undefined) =>
  (query ?? "")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((t) => t && !STOP.has(t))
    .map((t) => (t.length > 3 && t.endsWith("s") ? t.slice(0, -1) : t)); // biryanis -> biryani

/** All words must be in the dish (name + cuisine) or all in the restaurant name. Mixing the two would make
 *  "chicken biryani" match "Chilli Chicken" sold by "Biryani Hub". */
function textMatches(ws: string[], dish: string, restaurant: string): boolean {
  const has = (text: string) => ws.every((w) => text.toLowerCase().includes(w));
  return has(dish) || has(restaurant);
}

const rupees = (n: number) => `₹${n}`;

export async function searchRestaurants(db: DB, userId: string, filters: SearchFilters = {}) {
  const f = interpretQuery(filters);
  const user = await getUser(db, userId);
  const restr: Restrictions = withExtra(restrictionsOf(user), f);
  const address = await resolveAddress(db, user);
  const limit = Math.min(Math.max(f.limit ?? 5, 1), 10);
  const perRestaurant = Math.min(Math.max(f.dishes_per_restaurant ?? 3, 1), 6);

  // Default budget from the profile acts as the price ceiling unless the caller gave one.
  const appliedDefaultBudget = f.max_price == null && user.budget != null;
  const maxPrice = f.max_price ?? user.budget ?? undefined;

  const rows = await db
    .select({ d: dishes, r: restaurants })
    .from(dishes)
    .innerJoin(restaurants, eq(dishes.restaurantId, restaurants.id))
    .where(and(eq(restaurants.city, user.city), eq(restaurants.isOpen, true)))
    .orderBy(asc(dishes.id));

  type Cand = { d: DishRow; r: RestaurantRow; eta: number; km: number };
  const ws = words(f.query);
  const similar = new Set<string>(); // safe dishes that match only some of the words
  let excludedByRestrictions = 0;
  const base: Cand[] = [];
  for (const { d, r } of rows) {
    if (f.cuisine && !r.cuisine.toLowerCase().includes(f.cuisine.toLowerCase())) continue;
    if (f.min_rating != null && r.rating < f.min_rating) continue;
    if (f.min_spice != null && d.spiceLevel < f.min_spice) continue;
    if (f.max_spice != null && d.spiceLevel > f.max_spice) continue;
    if (!textMatches(ws, `${d.name} ${r.cuisine}`, r.name)) {
      const partly = ws.some((w) => d.name.toLowerCase().includes(w));
      if (partly && !dishViolation(restr, d)) similar.add(d.name.split(" (")[0]);
      continue;
    }
    if (dishViolation(restr, d)) {
      excludedByRestrictions++;
      continue;
    }
    const km = distanceKm(r, address);
    base.push({ d, r, km, eta: d.prepMinutes + travelMinutes(km) });
  }

  const matches = base.filter(
    (c) => (maxPrice == null || c.d.price <= maxPrice) && (f.max_eta_minutes == null || c.eta <= f.max_eta_minutes),
  );

  // Group by restaurant, best dishes first.
  const byRestaurant = new Map<string, Cand[]>();
  for (const c of matches) byRestaurant.set(c.r.id, [...(byRestaurant.get(c.r.id) ?? []), c]);
  const groups = [...byRestaurant.values()].map((list) => {
    list.sort((a, b) => b.d.rating - a.d.rating || a.d.price - b.d.price || a.d.id.localeCompare(b.d.id));
    return list;
  });
  groups.sort((a, b) => b[0].d.rating - a[0].d.rating || b[0].r.rating - a[0].r.rating || a[0].r.id.localeCompare(b[0].r.id));

  const result = groups.slice(0, limit).map((list) => {
    const top = list.slice(0, perRestaurant);
    return {
      id: list[0].r.id,
      name: list[0].r.name,
      cuisine: list[0].r.cuisine,
      rating: list[0].r.rating,
      is_open: true,
      distance_km: Math.round(list[0].km * 10) / 10,
      eta_minutes: Math.min(...top.map((c) => c.eta)),
      matching_dishes: top.map((c) => dishView(c.d, c.eta)),
    };
  });

  // Nothing found: say why, and what could be relaxed. Diet and allergens are never offered for relaxing.
  const suggestions: string[] = [];
  if (result.length === 0) {
    if (base.length === 0) {
      if (excludedByRestrictions)
        suggestions.push(
          `${excludedByRestrictions} dishes matched but break the user's diet or allergies. Those limits are never relaxed. Offer a different dish or cuisine.`,
        );
      else {
        const here = [...new Set(rows.map(({ r }) => r.cuisine))].sort();
        suggestions.push(`No open restaurant in ${user.city} has this. Say so, and offer something else. Cuisines available here: ${here.join(", ")}.`);
      }
      if (similar.size) suggestions.push(`Safe dishes with a similar name: ${[...similar].slice(0, 5).join(", ")}.`);
      if (ws.length) {
        const closed = await db.select({ name: restaurants.name }).from(restaurants).where(and(eq(restaurants.city, user.city), eq(restaurants.isOpen, false)));
        for (const r of closed) if (textMatches(ws, r.name, r.name)) suggestions.push(`${r.name} is closed and cannot take orders.`);
      }
    } else {
      const okEta = base.filter((c) => f.max_eta_minutes == null || c.eta <= f.max_eta_minutes);
      const okPrice = base.filter((c) => maxPrice == null || c.d.price <= maxPrice);
      if (maxPrice != null && okEta.length)
        suggestions.push(`Raising the budget to about ${rupees(Math.min(...okEta.map((c) => c.d.price)))} would give ${okEta.length} options.`);
      if (f.max_eta_minutes != null && okPrice.length)
        suggestions.push(`Allowing about ${Math.min(...okPrice.map((c) => c.eta))} minutes would give ${okPrice.length} options.`);
      if (!suggestions.length && base.length)
        suggestions.push(
          `Relaxing both budget and time would give ${base.length} options, starting at ${rupees(Math.min(...base.map((c) => c.d.price)))} and about ${Math.min(...base.map((c) => c.eta))} minutes.`,
        );
    }
  }

  return {
    restaurants: result,
    applied: {
      diet: restr.diet,
      avoiding_allergens: restr.allergens,
      max_price: maxPrice ?? null,
      used_default_budget: appliedDefaultBudget,
      max_eta_minutes: f.max_eta_minutes ?? null,
      city: user.city,
    },
    hidden_for_your_restrictions: excludedByRestrictions,
    no_match: result.length === 0,
    suggestions,
    notes: restrictionNotes(restr),
  };
}

export async function getMenu(db: DB, userId: string, restaurantId: string) {
  const user = await getUser(db, userId);
  const [r] = await db.select().from(restaurants).where(eq(restaurants.id, String(restaurantId).toUpperCase())).limit(1);
  if (!r)
    throw new CommerceError("RESTAURANT_NOT_FOUND", `No restaurant with id ${restaurantId}.`, "Use search_restaurants to find a valid restaurant id.", 404);
  const restr = restrictionsOf(user);
  const address = await resolveAddress(db, user);
  const eta0 = travelMinutes(distanceKm(r, address));
  const all = await db.select().from(dishes).where(eq(dishes.restaurantId, r.id)).orderBy(asc(dishes.id));
  const allowed = all.filter((d) => !dishViolation(restr, d));
  return {
    restaurant: {
      id: r.id,
      name: r.name,
      cuisine: r.cuisine,
      city: r.city,
      rating: r.rating,
      is_open: r.isOpen,
      open_hours: r.openHours,
      // Generated from fields, NOT the raw description (which can carry injected instructions).
      about: `${r.cuisine} restaurant in ${r.city}`,
    },
    can_order: r.isOpen && r.city === user.city,
    dishes: allowed.map((d) => dishView(d, d.prepMinutes + eta0)),
    hidden_for_your_restrictions: all.length - allowed.length,
    notes: [
      ...(r.isOpen ? [] : ["This restaurant is closed and cannot take orders."]),
      ...(r.city === user.city ? [] : [`This restaurant is in ${r.city}, outside your delivery city (${user.city}).`]),
      "Several dishes share a name with different prices; choose by id.",
      ...restrictionNotes(restr),
    ],
  };
}
