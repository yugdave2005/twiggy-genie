// The profile inputs shared by sign-up and the profile page.
import { ALLERGENS, CITIES } from "@/commerce/vocab";

const DIETS = [
  ["veg", "Vegetarian"],
  ["jain", "Jain"],
  ["eggetarian", "Eggetarian"],
  ["nonveg", "Non-vegetarian"],
];

export type FieldValues = { city: string; diet: string; allergens: string[]; budget: number | null };

/** Reads the fields back out of a submitted form. */
export function readFields(form: FormData): FieldValues {
  const budget = Number(form.get("budget"));
  return {
    city: String(form.get("city")),
    diet: String(form.get("diet")),
    allergens: form.getAll("allergens").map(String),
    budget: budget > 0 ? Math.round(budget) : null,
  };
}

export function ProfileFields({ initial }: { initial?: FieldValues }) {
  const extra = (initial?.allergens ?? []).filter((a) => !(ALLERGENS as readonly string[]).includes(a));
  return (
    <>
      <div className="grid grid-cols-2 gap-3">
        <label className="text-sm font-medium">
          City
          <select name="city" defaultValue={initial?.city ?? "Bengaluru"} className="field">
            {CITIES.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
        </label>
        <label className="text-sm font-medium">
          Diet
          <select name="diet" defaultValue={initial?.diet ?? "veg"} className="field">
            {DIETS.map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
      </div>
      <fieldset>
        <legend className="text-sm font-medium">Allergies</legend>
        <div className="mt-2 flex flex-wrap gap-2">
          {[...ALLERGENS, ...extra].map((a) => (
            <label
              key={a}
              className="cursor-pointer rounded-full border border-line bg-white px-3 py-1.5 text-sm has-checked:border-chilli has-checked:bg-chilli has-checked:text-white has-focus-visible:outline-2 has-focus-visible:outline-leaf"
            >
              <input type="checkbox" name="allergens" value={a} defaultChecked={initial?.allergens.includes(a)} className="sr-only" />
              {a.replace("_", " ")}
            </label>
          ))}
        </div>
      </fieldset>
      <label className="block text-sm font-medium">
        Default budget, ₹ (optional)
        <input name="budget" type="number" min={1} max={100000} inputMode="numeric" defaultValue={initial?.budget ?? ""} className="field" />
      </label>
    </>
  );
}
