// Small pictures: the veg / egg / non-veg mark from Indian packaging, a spice meter, dish tiles and tracking icons.
export function DietMark({ type }: { type: string }) {
  const [color, label] =
    type === "veg" ? ["#17683f", "Vegetarian"] : type === "egg" ? ["#c98a00", "Contains egg"] : ["#8f2a16", "Non-vegetarian"];
  return (
    <svg viewBox="0 0 16 16" className="size-3.5 shrink-0" role="img" aria-label={label}>
      <rect x="1" y="1" width="14" height="14" rx="2" fill="white" stroke={color} strokeWidth="1.6" />
      {type === "nonveg" ? <path d="M8 4.2 12 11.4H4Z" fill={color} /> : <circle cx="8" cy="8" r="3.4" fill={color} />}
    </svg>
  );
}

export function Spice({ level }: { level: number }) {
  if (!level) return null;
  return (
    <span className="inline-flex items-center gap-0.5" role="img" aria-label={`Spice ${level} of 5`}>
      {[1, 2, 3, 4, 5].map((n) => (
        <i key={n} className={`h-2.5 w-1 rounded-full ${n <= level ? "bg-chilli" : "bg-line"}`} />
      ))}
    </span>
  );
}

// The dataset has no photos, so each dish gets a picture and colour by type. Decoration only: rules never read names.
const LOOKS: [RegExp, string, string][] = [
  [/biryani|rice|khichdi|upma/i, "🍛", "#fbe7b8"],
  [/noodle/i, "🍜", "#fde2cf"],
  [/dosa|idli|vada$|vada \(/i, "🥞", "#f8e6bd"],
  [/salad|sprouts|quinoa/i, "🥗", "#dcefc4"],
  [/jamun|rasmalai|custard|brownie|chikki/i, "🍮", "#f9dde3"],
  [/fish|prawn|crab/i, "🦐", "#d3ebee"],
  [/chicken|mutton|rogan/i, "🍗", "#fbdccb"],
  [/puri|bhel|dabeli|pav|roll|chaat/i, "🥙", "#fde9b0"],
  [/paratha|bhature|thali/i, "🫓", "#f7e3c3"],
];

export function DishTile({ name, className = "" }: { name: string; className?: string }) {
  const [, emoji, color] = LOOKS.find(([words]) => words.test(name)) ?? [null, "🍲", "#fde2c4"];
  return (
    <span aria-hidden className={`grid shrink-0 place-items-center rounded-xl ${className}`} style={{ background: color }}>
      {emoji}
    </span>
  );
}

const PATHS: Record<string, string> = {
  PLACED: "M7 3h10v18l-2.5-1.6L12 21l-2.5-1.6L7 21zM10 8h4M10 12h4",
  ACCEPTED: "M4 10l1.5-5h13L20 10M5 10v9h14v-9M4 10h16M10 19v-5h4v5",
  PREPARING: "M4 11h13v3a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5zM17 12h4M8 7c0-1.5 1.5-1.5 1.5-3M12.5 7c0-1.5 1.5-1.5 1.5-3",
  OUT_FOR_DELIVERY: "M6 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM18 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM8 17h8M4 13h8l3 4M14 6h2.5L18 15M4 8h5v5H4z",
  DELIVERED: "M4 11l8-7 8 7M6 10v10h12V10M9.5 15l2 2 3.5-4",
  send: "M12 19V5M6 11l6-6 6 6",
  stop: "M8 8h8v8H8z",
  mic: "M12 4a2.5 2.5 0 0 1 2.5 2.5v5a2.5 2.5 0 0 1-5 0v-5A2.5 2.5 0 0 1 12 4zM6.5 11.5a5.5 5.5 0 0 0 11 0M12 17v3",
  check: "M6 12.5l4 4 8-9",
};

export function Icon({ name, className = "size-5" }: { name: string; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d={PATHS[name]} />
    </svg>
  );
}

/** Genie's face beside its replies: a leaf on a green disc. */
export function Avatar() {
  return (
    <svg viewBox="0 0 32 32" className="size-8 shrink-0" aria-hidden>
      <circle cx="16" cy="16" r="16" fill="#17683f" />
      <path d="M9 21C8 13 14 8.5 23 9c.5 9-4 15-12 13.5" fill="#dff0c8" />
      <path d="M8.5 24c2-5 5.5-8.5 10-11" stroke="#17683f" strokeWidth="1.6" fill="none" strokeLinecap="round" />
    </svg>
  );
}
