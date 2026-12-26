// Typed output schemas for the MCP tools. The SDK checks every result against these before sending it.
import { z } from "zod";

const Dish = z.object({
  id: z.string(),
  name: z.string(),
  price: z.number().int().describe("Rupees"),
  veg_type: z.string(),
  jain_friendly: z.boolean(),
  spice_level: z.number().int().describe("0 (none) to 5 (very hot)"),
  allergens: z.array(z.string()),
  prep_minutes: z.number(),
  eta_minutes: z.number().describe("Estimated delivery time: prep + travel"),
  rating: z.number(),
});

const Line = z.object({ dish_id: z.string(), name: z.string(), qty: z.number(), unit_price: z.number(), line_total: z.number() });
const Place = z.object({ id: z.string(), name: z.string() });
const Address = z.object({ line: z.string(), city: z.string(), lat: z.number(), lng: z.number() });

export const SearchOut = z.object({
  restaurants: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      cuisine: z.string(),
      rating: z.number(),
      is_open: z.boolean(),
      distance_km: z.number(),
      eta_minutes: z.number(),
      matching_dishes: z.array(Dish),
    }),
  ),
  applied: z.object({
    diet: z.string(),
    avoiding_allergens: z.array(z.string()),
    max_price: z.number().nullable(),
    used_default_budget: z.boolean(),
    max_eta_minutes: z.number().nullable(),
    city: z.string(),
  }),
  hidden_for_your_restrictions: z.number(),
  no_match: z.boolean(),
  suggestions: z.array(z.string()),
  notes: z.array(z.string()),
});

export const MenuOut = z.object({
  restaurant: Place.extend({
    cuisine: z.string(),
    city: z.string(),
    rating: z.number(),
    is_open: z.boolean(),
    open_hours: z.string(),
    about: z.string(),
  }),
  can_order: z.boolean(),
  dishes: z.array(Dish),
  hidden_for_your_restrictions: z.number(),
  notes: z.array(z.string()),
});

export const CartOut = z.object({
  version: z.number(),
  restaurant: Place.extend({ is_open: z.boolean() }).nullable(),
  items: z.array(
    Line.extend({ veg_type: z.string(), spice_level: z.number(), allergens: z.array(z.string()), prep_minutes: z.number() }),
  ),
  item_count: z.number(),
  total: z.number(),
  eta_minutes: z.number().nullable(),
  warnings: z.array(z.string()),
  notes: z.array(z.string()),
});

export const PreviewOut = z.object({
  confirmation_id: z.string(),
  expires_at: z.string(),
  restaurant: Place,
  items: z.array(Line),
  total: z.number(),
  eta_minutes: z.number(),
  eta_note: z.string(),
  delivery_address: Address,
  needs_high_value_confirmation: z.boolean(),
  warnings: z.array(z.string()),
  notes: z.array(z.string()),
  next_step: z.string(),
});

export const OrderOut = z.object({
  order_id: z.string(),
  status: z.enum(["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED", "CANCELLED"]),
  placed_at: z.string(),
  restaurant: Place,
  items: z.array(Line),
  total: z.number(),
  delivery_address: Address,
  eta_minutes: z.number(),
  eta_remaining_minutes: z.number(),
  eta_note: z.string(),
  timeline: z.array(z.object({ status: z.string(), at: z.string() })),
  can_cancel: z.boolean(),
});

export const PlaceOut = OrderOut.extend({ idempotent_replay: z.boolean().describe("True if this id had already been used; no new order was made") });
export const CancelOut = OrderOut.extend({ cancelled: z.boolean(), message: z.string() });
