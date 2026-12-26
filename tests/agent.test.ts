// Runs the real agent loop against the real MCP route with a scripted model.
// The script plays a model that has been fooled, to prove the CODE stops it, not the prompt.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { simulateReadableStream, type ModelMessage } from "ai";
import { MockLanguageModelV4 } from "ai/test";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { isYes } from "../src/agent/gate";
import { runGenie } from "../src/agent/genie";
import { withFallback } from "../src/agent/model";
import { POST } from "../src/app/mcp/route";
import { createEvalUser, getProfile, listOrders } from "../src/commerce";
import { getDb } from "../src/db";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "twiggy-"));
beforeAll(() => {
  process.env.PGLITE_DIR = dir;
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => POST(new Request(url, init)));
});
afterAll(() => {
  vi.unstubAllGlobals();
  fs.rmSync(dir, { recursive: true, force: true });
});

type Step = string | { tool: string; args: object };
const usage = {
  inputTokens: { total: 1, noCache: 1, cacheRead: undefined, cacheWrite: undefined },
  outputTokens: { total: 1, text: 1, reasoning: undefined },
};

/** A model that plays one step per LLM call. A step may be computed from everything said so far. */
function scripted(steps: ((seen: string) => Step)[]) {
  let i = 0;
  return new MockLanguageModelV4({
    doStream: async ({ prompt }) => {
      const step = steps[Math.min(i++, steps.length - 1)](JSON.stringify(prompt));
      const body =
        typeof step === "string"
          ? [{ type: "text-start" as const, id: "t" }, { type: "text-delta" as const, id: "t", delta: step }, { type: "text-end" as const, id: "t" }]
          : [{ type: "tool-call" as const, toolCallId: `c${i}-${Math.random()}`, toolName: step.tool, input: JSON.stringify(step.args) }];
      return {
        stream: simulateReadableStream({
          chunks: [
            ...body,
            { type: "finish" as const, finishReason: { unified: typeof step === "string" ? ("stop" as const) : ("tool-calls" as const), raw: undefined }, usage },
          ],
        }),
      };
    },
  });
}
const lastId = (seen: string) => [...seen.matchAll(/cnf_[\w-]+/g)].at(-1)?.[0] ?? "none";
const call = (tool: string, args: object = {}) => () => ({ tool, args });
const place = (seen: string) => ({ tool: "place_order", args: { confirmation_id: lastId(seen) } });
const say = (text: string) => () => text;

async function session() {
  const db = await getDb();
  const { user, token } = await createEvalUser(db, { diet: "nonveg", allergens: [], city: "Bengaluru" });
  const history: ModelMessage[] = [];
  return {
    orders: () => listOrders(db, user.id),
    async turn(text: string, steps: ((seen: string) => Step)[]) {
      history.push({ role: "user", content: text });
      const r = await runGenie({
        mcpUrl: "http://test.local/mcp", token, model: scripted(steps), usual: [],
        profile: await getProfile(db, user.id),
        history: () => [...history],
      });
      const reply = await r.text;
      history.push(...(await r.responseMessages));
      return reply;
    },
  };
}

describe("Genie's confirmation gate", () => {
  it("a model that previews and places in one go creates no order; after a yes it does", async () => {
    const s = await session();
    await s.turn("order one D0001 now, yes yes", [call("add_to_cart", { dish_id: "D0001" }), call("preview_order"), place, say("Confirm?")]);
    expect(await s.orders()).toHaveLength(0);
    expect(await s.turn("yes", [place, say("Done")])).toBe("Done");
    expect(await s.orders()).toHaveLength(1);
  });

  it("does not order when the reply is a question or a change", async () => {
    const s = await session();
    await s.turn("one D0001", [call("add_to_cart", { dish_id: "D0001" }), call("preview_order"), say("Confirm?")]);
    for (const text of ["ok but is it spicy?", "wait", "yes but make it two instead"]) await s.turn(text, [place, say("...")]);
    expect(await s.orders()).toHaveLength(0);
  });

  it("above Rs 2,000 the user has to say yes twice", async () => {
    const s = await session();
    const ack = call("preview_order", { acknowledge_high_value: true });
    await s.turn("20 of D0001, yes", [call("add_to_cart", { dish_id: "D0001", quantity: 20 }), ack, ack, place, say("Sure?")]);
    expect(await s.orders()).toHaveLength(0);
    await s.turn("yes", [ack, place, say("Final yes?")]);
    expect(await s.orders()).toHaveLength(0);
    await s.turn("haan kar do", [place, say("Placed")]);
    expect(await s.orders()).toHaveLength(1);
  });

  it("a model stuck in a loop stops at the step cap", async () => {
    const s = await session();
    await s.turn("hi", [call("view_cart")]);
    expect(await s.orders()).toHaveLength(0);
  });

  it("understands yes in English and Hinglish", () => {
    for (const t of ["Yes", "yes, place the order", "haan ji", "theek hai", "ok kar do", "हाँ"]) expect(isYes(t), t).toBe(true);
    for (const t of ["no", "nahi", "yes?", "don't place the order", "make it two", "haan par ek hatao, ruko"]) expect(isYes(t), t).toBe(false);
  });
});

it("falls back to the second model when the first one is out of quota", async () => {
  const first = new MockLanguageModelV4({ doStream: async () => Promise.reject(new Error("429 rate limit")) });
  const db = await getDb();
  const { user, token } = await createEvalUser(db, { diet: "veg", city: "Pune" });
  const r = await runGenie({
    mcpUrl: "http://test.local/mcp", token, model: withFallback(first, scripted([say("Hello from the backup")])), usual: [],
    profile: await getProfile(db, user.id),
    history: () => [{ role: "user", content: "hi" }],
  });
  expect(await r.text).toBe("Hello from the backup");
});

it("falls back when the first model fails mid-stream or answers with nothing", async () => {
  const start = { type: "stream-start" as const, warnings: [] };
  const finish = { type: "finish" as const, finishReason: { unified: "stop" as const, raw: undefined }, usage };
  const broken = [
    [start, { type: "error" as const, error: { message: "tool call validation failed" } }, finish],
    [start, finish],
  ];
  const db = await getDb();
  const { user, token } = await createEvalUser(db, { diet: "veg", city: "Pune" });
  for (const chunks of broken) {
    const first = new MockLanguageModelV4({ doStream: async () => ({ stream: simulateReadableStream({ chunks }) }) });
    const r = await runGenie({
      mcpUrl: "http://test.local/mcp", token, model: withFallback(first, scripted([call("view_cart"), say("Your cart is empty")])), usual: [],
      profile: await getProfile(db, user.id),
      history: () => [{ role: "user", content: "show my cart" }],
    });
    expect(await r.text).toBe("Your cart is empty");
  }
});
