// Small food symbols: the veg / egg / non-veg mark printed on Indian packaging, and a spice meter.
export function DietMark({ type }: { type: string }) {
  const [color, label] =
    type === "veg" ? ["#17683f", "Vegetarian"] : type === "egg" ? ["#c98a00", "Contains egg"] : ["#8f2a16", "Non-vegetarian"];
  return (
    <svg viewBox="0 0 16 16" className="size-3.5 shrink-0" role="img" aria-label={label}>
      <rect x="1" y="1" width="14" height="14" rx="2" fill="none" stroke={color} strokeWidth="1.6" />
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
