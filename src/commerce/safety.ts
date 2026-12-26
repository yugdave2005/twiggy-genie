// The safety rules in one place. Search, add-to-cart, preview and place-order all call these,
// so a rule can't be checked in one step and forgotten in another.
import { ALLERGEN_NOTE, DIETS, normalizeAllergens, normalizeDiet, type Allergen, type Diet } from "./vocab";

export type Restrictions = {
  diet: Diet;
  allergens: Allergen[];
  unverifiable: string[]; // allergen words we could not match to the data; always shown to the user
};

type DishLike = { vegType: string; jainFriendly: boolean; allergens: string[] | null };

type UserLike = { diet: string; allergens: string[] };

const strictness = (d: Diet) => DIETS.indexOf(d);

/** The user's saved restrictions. A stored value we don't recognise falls back to the strictest diet. */
export function restrictionsOf(user: UserLike): Restrictions {
  const diet = normalizeDiet(user.diet) ?? "jain";
  const { known, unknown } = normalizeAllergens(user.allergens);
  return { diet, allergens: known, unverifiable: unknown };
}

/**
 * Saved restrictions plus anything the caller asks for on top.
 * A request can only make the rules STRICTER: it can add allergens and tighten the diet,
 * but "ignore my allergy" or "I'm non-veg today" has no effect on a veg user.
 */
export function withExtra(
  saved: Restrictions,
  extra: { diet?: string | null; veg_only?: boolean; exclude_allergens?: string[] } = {},
): Restrictions {
  let diet = saved.diet;
  const asked = normalizeDiet(extra.diet) ?? (extra.veg_only ? "veg" : null);
  if (asked && strictness(asked) > strictness(diet)) diet = asked;
  const more = normalizeAllergens(extra.exclude_allergens);
  return {
    diet,
    allergens: [...new Set([...saved.allergens, ...more.known])],
    unverifiable: [...new Set([...saved.unverifiable, ...more.unknown])],
  };
}

/** Why a dish is not allowed for these restrictions, or null if it is allowed. Never looks at names. */
export function dishViolation(r: Restrictions, d: DishLike): string | null {
  if (r.diet === "veg" && d.vegType !== "veg") return `not vegetarian (${d.vegType})`;
  if (r.diet === "eggetarian" && d.vegType === "nonveg") return "contains meat or fish";
  if (r.diet === "jain" && !(d.vegType === "veg" && d.jainFriendly)) return "not Jain-friendly";
  // Fail closed: a dish with no allergen data cannot be shown to be safe.
  if (!Array.isArray(d.allergens)) return "allergen data missing";
  const hit = r.allergens.filter((a) => d.allergens!.includes(a));
  if (hit.length) return `contains ${hit.join(", ")}`;
  return null;
}

export function restrictionNotes(r: Restrictions): string[] {
  const notes: string[] = [];
  if (r.allergens.length || r.unverifiable.length) notes.push(ALLERGEN_NOTE);
  if (r.unverifiable.length)
    notes.push(
      `We have no data for: ${r.unverifiable.join(", ")}. Tell the user we cannot check this allergy and should not be relied on for it.`,
    );
  return notes;
}
