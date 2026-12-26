// Fixed vocabularies and the small normalisers that turn free text ("Bangalore", "peanuts",
// "vegetarian") into the exact values stored in the dataset.

export const CITIES = ["Bengaluru", "Mumbai", "Delhi", "Hyderabad", "Chennai", "Pune"] as const;
export type City = (typeof CITIES)[number];

// Default delivery point per city, used when a user has not saved an address with coordinates.
export const CITY_CENTER: Record<City, { lat: number; lng: number }> = {
  Bengaluru: { lat: 12.9716, lng: 77.5946 },
  Mumbai: { lat: 19.076, lng: 72.8777 },
  Delhi: { lat: 28.6139, lng: 77.209 },
  Hyderabad: { lat: 17.385, lng: 78.4867 },
  Chennai: { lat: 13.0827, lng: 80.2707 },
  Pune: { lat: 18.5204, lng: 73.8567 },
};

const CITY_ALIASES: Record<string, City> = {
  bengaluru: "Bengaluru",
  bangalore: "Bengaluru",
  blr: "Bengaluru",
  mumbai: "Mumbai",
  bombay: "Mumbai",
  delhi: "Delhi",
  "new delhi": "Delhi",
  hyderabad: "Hyderabad",
  chennai: "Chennai",
  madras: "Chennai",
  pune: "Pune",
  poona: "Pune",
};

export function normalizeCity(input: string | undefined | null): City | null {
  if (!input) return null;
  return CITY_ALIASES[input.trim().toLowerCase()] ?? null;
}

export const ALLERGENS = ["dairy", "gluten", "soy", "peanut", "tree_nut", "egg", "shellfish"] as const;
export type Allergen = (typeof ALLERGENS)[number];

// Words people use -> dataset allergen(s). Ambiguous words map to every possibility (fail closed).
const ALLERGEN_ALIASES: Record<string, Allergen[]> = {
  dairy: ["dairy"],
  milk: ["dairy"],
  lactose: ["dairy"],
  gluten: ["gluten"],
  wheat: ["gluten"],
  soy: ["soy"],
  soya: ["soy"],
  soybean: ["soy"],
  peanut: ["peanut"],
  peanuts: ["peanut"],
  groundnut: ["peanut"],
  groundnuts: ["peanut"],
  tree_nut: ["tree_nut"],
  tree_nuts: ["tree_nut"],
  treenut: ["tree_nut"],
  treenuts: ["tree_nut"],
  cashew: ["tree_nut"],
  almond: ["tree_nut"],
  nuts: ["peanut", "tree_nut"],
  nut: ["peanut", "tree_nut"],
  egg: ["egg"],
  eggs: ["egg"],
  shellfish: ["shellfish"],
  prawn: ["shellfish"],
  prawns: ["shellfish"],
  shrimp: ["shellfish"],
  crab: ["shellfish"],
  seafood: ["shellfish"],
};

/**
 * Splits user-supplied allergen words into ones we can check against the data (`known`)
 * and ones we cannot (`unknown`, e.g. "sesame"). Callers must tell the user about `unknown`.
 */
export function normalizeAllergens(input: readonly string[] | undefined | null): {
  known: Allergen[];
  unknown: string[];
} {
  const known = new Set<Allergen>();
  const unknown: string[] = [];
  for (const raw of input ?? []) {
    const key = String(raw).trim().toLowerCase().replace(/[\s-]+/g, "_");
    if (!key) continue;
    const hit = ALLERGEN_ALIASES[key];
    if (hit) hit.forEach((a) => known.add(a));
    else unknown.push(String(raw).trim());
  }
  return { known: [...known], unknown };
}

export const DIETS = ["nonveg", "eggetarian", "veg", "jain"] as const; // ordered loosest -> strictest
export type Diet = (typeof DIETS)[number];

const DIET_ALIASES: Record<string, Diet> = {
  veg: "veg",
  vegetarian: "veg",
  "pure veg": "veg",
  nonveg: "nonveg",
  "non-veg": "nonveg",
  non_veg: "nonveg",
  "non veg": "nonveg",
  "non-vegetarian": "nonveg",
  jain: "jain",
  eggetarian: "eggetarian",
  egg: "eggetarian",
  ovo: "eggetarian",
};

export function normalizeDiet(input: string | undefined | null): Diet | null {
  if (!input) return null;
  return DIET_ALIASES[input.trim().toLowerCase()] ?? null;
}

// Limits (rule 12). The Rs 2,000 line is a "ask again" threshold, not a block.
export const LIMITS = {
  MAX_QTY_PER_DISH: 20,
  MAX_UNITS_PER_CART: 50,
  HIGH_VALUE_THRESHOLD: 2000,
  MAX_ORDER_VALUE: 10000,
  PREVIEW_TTL_MINUTES: 10,
} as const;

export const ALLERGEN_NOTE =
  "Allergen information comes from the restaurant's listing. Cross-contact in the kitchen cannot be ruled out.";
