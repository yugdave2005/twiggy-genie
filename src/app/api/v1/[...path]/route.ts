// Commerce REST API. Thin: every line calls a function in src/commerce, the same ones the MCP tools call.
import * as c from "@/commerce";
import { getDb, type DB } from "@/db";
import { readJson, requireUserId, respond } from "@/lib/http";

type Ctx = { db: DB; userId: string; url: URL; id: string; body: () => Promise<Record<string, unknown>> };
type Handler = (x: Ctx) => Promise<unknown>;

const num = (v: string | null) => (v == null || v === "" || Number.isNaN(Number(v)) ? undefined : Number(v));
const str = (v: unknown) => (v == null ? undefined : String(v));

const routes: Record<string, Handler> = {
  "GET profile": ({ db, userId }) => c.getProfile(db, userId),
  "PUT profile": async ({ db, userId, body }) => {
    const { address, ...patch } = await body();
    await c.updateProfile(db, userId, patch);
    if (address && typeof address === "object") await c.saveAddress(db, userId, address as { line: string; lat?: number; lng?: number });
    return c.getProfile(db, userId);
  },
  // A long-lived bearer token for Claude Desktop, Cursor and so on. Shown once, stored hashed.
  "POST tokens": async ({ db, userId }) => ({ token: await c.createToken(db, userId, "mcp", 60 * 60 * 24 * 60) }),

  "GET restaurants": ({ db, userId }) => c.listRestaurants(db, userId),
  "GET restaurants/:id/menu": ({ db, userId, id }) => c.getMenu(db, userId, id),
  "GET search": ({ db, userId, url }) => {
    const q = url.searchParams;
    return c.searchRestaurants(db, userId, {
      query: str(q.get("query")),
      cuisine: str(q.get("cuisine")),
      veg_only: q.get("veg_only") === "true",
      max_price: num(q.get("max_price")),
      min_rating: num(q.get("min_rating")),
      max_eta_minutes: num(q.get("max_eta_minutes")),
      min_spice: num(q.get("min_spice")),
      max_spice: num(q.get("max_spice")),
      exclude_allergens: q.get("exclude_allergens")?.split(","),
      limit: num(q.get("limit")),
    });
  },

  "GET cart": ({ db, userId }) => c.getCartView(db, userId),
  "PUT cart": async ({ db, userId, body }) => c.addToCart(db, userId, (await body()) as c.AddToCartInput),
  "DELETE cart": ({ db, userId }) => c.clearCart(db, userId),

  "POST previews": async ({ db, userId, body }) => c.previewOrder(db, userId, (await body()) as c.PreviewInput),
  "GET orders": ({ db, userId }) => c.listOrders(db, userId),
  "POST orders": async ({ db, userId, body }) => c.placeOrder(db, userId, String((await body()).confirmation_id ?? "")),
  "GET orders/:id": ({ db, userId, id }) => c.trackOrder(db, userId, id),
  "POST orders/:id/cancel": ({ db, userId, id }) => c.cancelOrder(db, userId, id),
};

function handle(req: Request, { params }: { params: Promise<{ path: string[] }> }) {
  return respond(async () => {
    const [head, id, tail] = (await params).path;
    const pattern = [head, id && ":id", tail].filter(Boolean).join("/");
    const route = routes[`${req.method} ${pattern}`];
    if (!route) throw new c.CommerceError("NOT_FOUND", "No such endpoint.", "See the README for the list of endpoints.", 404);
    const userId = await requireUserId(req);
    return route({ db: await getDb(), userId, url: new URL(req.url), id: id ?? "", body: () => readJson(req) });
  });
}

export { handle as GET, handle as POST, handle as PUT, handle as DELETE };
