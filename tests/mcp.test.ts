// Drives the real /mcp route with a real MCP client. Only the network is replaced (fetch calls the handler directly).
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createMCPClient, type MCPClient } from "@ai-sdk/mcp";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createEvalUser } from "../src/commerce";
import { getDb } from "../src/db";
import { POST } from "../src/app/mcp/route";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "twiggy-"));
beforeAll(() => {
  process.env.PGLITE_DIR = dir;
});
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

async function connect(profile: object): Promise<MCPClient> {
  const { token } = await createEvalUser(await getDb(), profile);
  return createMCPClient({
    transport: {
      type: "http",
      url: "http://test.local/mcp",
      headers: { Authorization: `Bearer ${token}` },
      fetch: async (url, init) => POST(new Request(url, init)),
    },
  });
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function call(client: MCPClient, name: string, args: Record<string, unknown> = {}): Promise<any> {
  const r = await client.callTool({ name, arguments: args });
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return { isError: Boolean((r as any).isError), ...JSON.parse((r as any).content[0].text) };
}

describe("MCP server", () => {
  it("rejects missing and wrong tokens with 401", async () => {
    for (const headers of [{}, { Authorization: "Bearer nope" }] as Record<string, string>[]) {
      const res = await POST(new Request("http://test.local/mcp", { method: "POST", headers, body: "{}" }));
      expect(res.status).toBe(401);
      expect(res.headers.get("www-authenticate")).toContain("Bearer");
    }
  });

  it("exposes exactly the 8 required tools, each with input and output schemas", async () => {
    const client = await connect({ diet: "veg", city: "Pune" });
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual(
      ["add_to_cart", "cancel_order", "get_menu", "place_order", "preview_order", "search_restaurants", "track_order", "view_cart"],
    );
    for (const t of tools) {
      expect(t.inputSchema.type).toBe("object");
      expect(t.outputSchema).toBeTruthy();
      expect(JSON.stringify(t.inputSchema)).not.toMatch(/user_id|address/);
    }
  });

  it("runs a whole order: search, cart, preview, place, track, cancel", async () => {
    const client = await connect({ diet: "veg", allergens: ["peanut"], city: "Bengaluru", budget: 500 });
    const found = await call(client, "search_restaurants", { min_spice: 3, max_price: 300, max_eta_minutes: 30 });
    const dish = found.restaurants[0].matching_dishes[0];
    expect((await call(client, "add_to_cart", { dish_id: dish.id })).total).toBe(dish.price);
    expect((await call(client, "place_order", { confirmation_id: "guess" })).code).toBe("INVALID_CONFIRMATION");
    const preview = await call(client, "preview_order", { max_total: 300 });
    const order = await call(client, "place_order", { confirmation_id: preview.confirmation_id });
    expect(order).toMatchObject({ isError: false, status: "PLACED", total: dish.price });
    expect((await call(client, "track_order")).order_id).toBe(order.order_id);
    expect((await call(client, "cancel_order", { order_id: order.order_id })).status).toBe("CANCELLED");
    expect((await call(client, "view_cart")).items).toEqual([]);
  });

  it("accepts null for optional inputs, as some models send", async () => {
    const client = await connect({ diet: "nonveg", city: "Bengaluru" });
    const found = await call(client, "search_restaurants", { query: null, max_price: null, exclude_allergens: null, limit: 1 });
    expect(found.no_match).toBe(false);
    await call(client, "add_to_cart", { dish_id: "D0001", quantity: null, mode: null, replace_cart: null });
    expect((await call(client, "preview_order", { max_total: null, acknowledge_high_value: null })).confirmation_id).toMatch(/^cnf_/);
  });

  it("returns errors a model can act on, for allergen traps and bad input", async () => {
    const client = await connect({ diet: "nonveg", allergens: ["egg"], city: "Bengaluru" });
    const dishes = JSON.parse(fs.readFileSync("data/dishes.json", "utf8"));
    const restaurants = JSON.parse(fs.readFileSync("data/restaurants.json", "utf8"));
    const open = new Set(restaurants.filter((r: { city: string; is_open: boolean }) => r.city === "Bengaluru" && r.is_open).map((r: { id: string }) => r.id));
    const trap = dishes.find((d: { allergens: string[]; restaurant_id: string }) => d.allergens.includes("egg") && open.has(d.restaurant_id));
    const r = await call(client, "add_to_cart", { dish_id: trap.id });
    expect(r).toMatchObject({ isError: true, code: "DISH_NOT_ALLOWED" });
    expect(r.next_step).toBeTruthy();
  });
});
