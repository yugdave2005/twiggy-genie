// Genie's chat endpoint: streams text and tool calls to the browser.
import { convertToModelMessages, createUIMessageStreamResponse, toUIMessageStream, type UIMessage } from "ai";
import { runGenie } from "@/agent/genie";
import { getModel, hasModelKey } from "@/agent/model";
import { CommerceError, createToken, getProfile, rateLimit, usualDishes } from "@/commerce";
import { getDb } from "@/db";
import { readJson, requireUserId, respond } from "@/lib/http";

export const maxDuration = 60;

const MAX_MESSAGES = 30;
const MAX_TEXT = 1000;

/** Our own public address. Never taken from the Host header in production, because a token is sent there. */
function ownOrigin(req: Request): string {
  if (process.env.APP_URL) return process.env.APP_URL.replace(/\/$/, "");
  if (process.env.VERCEL_ENV === "production") return `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`;
  if (process.env.VERCEL_URL) return `https://${process.env.VERCEL_URL}`;
  return new URL(req.url).origin;
}

/** Keeps the latest messages, starting at a user message, and drops anything that isn't user or assistant. */
function cleanMessages(input: unknown): UIMessage[] {
  const all = (Array.isArray(input) ? input : []) as UIMessage[];
  const recent = all.filter((m) => m && (m.role === "user" || m.role === "assistant") && Array.isArray(m.parts)).slice(-MAX_MESSAGES);
  const messages = recent.slice(Math.max(0, recent.findIndex((m) => m.role === "user")));
  const last = messages.at(-1);
  const text = last?.parts.map((p) => (p.type === "text" ? p.text : "")).join("") ?? "";
  if (last?.role !== "user" || !text.trim()) throw new CommerceError("EMPTY_MESSAGE", "Type a message first.", "Send some text.");
  if (text.length > MAX_TEXT) throw new CommerceError("MESSAGE_TOO_LONG", `Keep messages under ${MAX_TEXT} characters.`, "Shorten it.");
  return messages;
}

export const POST = (req: Request) =>
  respond(async () => {
    const userId = await requireUserId(req);
    if (!hasModelKey()) throw new CommerceError("NO_LLM_KEY", "Genie has no LLM key configured.", "Set GROQ_API_KEY or GOOGLE_GENERATIVE_AI_API_KEY.", 503);
    const messages = cleanMessages((await readJson(req)).messages);

    // Spending guard: per person and for the whole app, per day.
    const db = await getDb();
    await rateLimit(db, `chat:${userId}`, 100, 86400);
    await rateLimit(db, "chat:everyone", Number(process.env.CHAT_DAILY_LIMIT ?? 1000), 86400);

    const result = await runGenie({
      mcpUrl: `${ownOrigin(req)}/mcp`,
      token: await createToken(db, userId, "genie", 300), // lives for this turn only
      model: getModel(),
      profile: await getProfile(db, userId),
      usual: await usualDishes(db, userId),
      history: (tools) => convertToModelMessages(messages, { tools, ignoreIncompleteToolCalls: true }),
      abortSignal: req.signal,
    });

    return createUIMessageStreamResponse({
      stream: toUIMessageStream({
        stream: result.stream,
        sendReasoning: false,
        onError: (e) => {
          console.error(e);
          return /quota|rate|429|exhausted/i.test(String(e))
            ? "Genie's AI provider is busy or out of free quota. Wait a minute and try again."
            : "Genie hit a problem. Please try again.";
        },
      }),
    });
  });
