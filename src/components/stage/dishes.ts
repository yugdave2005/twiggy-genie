// The six showpiece dishes. Names, diets and allergens match the dataset, so the stage never tempts
// someone with a dish they can't eat or can't get in their city.
export type StageDish = {
  key: "dosa" | "jamun" | "puri" | "paneer" | "noodles" | "biryani";
  name: string;
  word: string; // the giant word behind the dish
  line: string;
  ask: string;
  veg: "veg" | "nonveg";
  jain: boolean;
  allergens: string[];
  cities: string[];
  bg: string; // page colour while this dish is showing
  deep: string; // darker shade for the giant word
  text: string; // readable on bg
};

const SOUTH = ["Bengaluru", "Chennai", "Hyderabad", "Mumbai", "Pune"];

export const DISHES: StageDish[] = [
  { key: "dosa", word: "Dosa", name: "Masala dosa", line: "Crisp, golden and longer than the plate", ask: "One masala dosa please", veg: "veg", jain: false, allergens: [], cities: SOUTH, bg: "#25784a", deep: "#124d2c", text: "#ffffff" },
  { key: "jamun", word: "Jamun", name: "Gulab jamun", line: "Warm, soft and soaked in syrup", ask: "One gulab jamun please", veg: "veg", jain: false, allergens: ["dairy", "gluten"], cities: ["Bengaluru", "Delhi", "Pune"], bg: "#cb4a70", deep: "#8c2145", text: "#ffffff" },
  { key: "biryani", word: "Biryani", name: "Chicken biryani", line: "Saffron rice, straight from the handi", ask: "One Hyderabadi chicken biryani please", veg: "nonveg", jain: false, allergens: [], cities: ["Chennai", "Hyderabad", "Mumbai"], bg: "#f0ab2e", deep: "#b86a07", text: "#17261c" },
  { key: "puri", word: "Puri", name: "Pani puri", line: "One bite, all at once, no talking", ask: "One pani puri please", veg: "veg", jain: false, allergens: ["gluten"], cities: ["Bengaluru", "Delhi", "Mumbai", "Pune"], bg: "#1f8277", deep: "#0c534b", text: "#ffffff" },
  { key: "paneer", word: "Paneer", name: "Paneer butter masala", line: "Order extra roti. You will need it", ask: "One paneer butter masala please", veg: "veg", jain: true, allergens: ["dairy"], cities: ["Bengaluru", "Delhi", "Pune"], bg: "#cc4a1f", deep: "#8a270a", text: "#ffffff" },
  { key: "noodles", word: "Hakka", name: "Hakka noodles", line: "Straight off a very hot wok", ask: "One veg hakka noodles please", veg: "veg", jain: false, allergens: ["gluten", "soy"], cities: ["Bengaluru", "Chennai", "Delhi", "Mumbai", "Pune"], bg: "#a92831", deep: "#650f16", text: "#ffffff" },
];

/** Only dishes this person can order: right city, diet and allergies. The server still checks every order. */
export function dishesFor(p: { city: string; diet: string; allergens: string[] }): StageDish[] {
  return DISHES.filter(
    (d) =>
      d.cities.includes(p.city) &&
      (d.veg === "veg" || p.diet === "nonveg") &&
      (p.diet !== "jain" || d.jain) &&
      !d.allergens.some((a) => p.allergens.includes(a)),
  );
}
