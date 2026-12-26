// Shapes the browser receives. Type-only imports, so no server code reaches the client bundle.
import type { CartView } from "@/commerce/cart";
import type { getProfile } from "@/commerce/users";
import type { orderView, previewOrder } from "@/commerce/orders";
import type { DishView, searchRestaurants } from "@/commerce/search";

export type Cart = CartView;
export type Dish = DishView;
export type Profile = Awaited<ReturnType<typeof getProfile>>;
export type Order = ReturnType<typeof orderView>;
export type Preview = Awaited<ReturnType<typeof previewOrder>>;
export type SearchResult = Awaited<ReturnType<typeof searchRestaurants>>;

/** fetch + JSON, throwing the server's own message on failure. */
export async function api<T>(path: string, method = "GET", body?: unknown): Promise<T> {
  const res = await fetch(path, {
    method,
    headers: body ? { "Content-Type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({ message: "The server did not answer properly." }));
  if (!res.ok) throw new Error(data.message);
  return data as T;
}
