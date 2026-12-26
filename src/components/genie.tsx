"use client";
// The main screen: chat on the left, live cart and order tracking on the right (a drawer on phones).
import { useChat } from "@ai-sdk/react";
import type { DynamicToolUIPart, UIMessage } from "ai";
import { DefaultChatTransport } from "ai/ui";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { CartPanel, STATUS_TEXT, Tracker } from "./cart-panel";
import { ToolCard, toolResult } from "./tool-card";
import { api, type Cart, type Order, type Profile } from "./types";
import { speak, useVoice } from "./use-voice";

const transport = new DefaultChatTransport({ api: "/api/chat" });
const CART_TOOLS = new Set(["add_to_cart", "place_order", "preview_order", "view_cart"]);

/** Suggestions that fit the time of day in India. */
function ideas(): string[] {
  const hour = Number(new Date().toLocaleString("en-GB", { timeZone: "Asia/Kolkata", hour: "2-digit", hour12: false }));
  if (hour >= 5 && hour < 11) return ["Something light for breakfast", "A dosa under ₹200", "Kuch meetha chahiye"];
  if (hour < 16 && hour >= 11) return ["Something spicy under ₹300 in 30 minutes", "A light, healthy lunch", "Lunch for two under ₹600"];
  if (hour >= 16 && hour < 19) return ["Evening snacks under ₹200", "Kuch chatpata khana hai", "Something sweet"];
  return ["Something spicy under ₹300 in 30 minutes", "Dinner for two under ₹600", "Aaj kuch teekha khilao"];
}

const textOf = (m?: UIMessage) => m?.parts.map((p) => (p.type === "text" ? p.text : "")).join(" ").trim() ?? "";

export function Genie({ profile }: { profile: Profile }) {
  const router = useRouter();
  const [input, setInput] = useState("");
  const [cart, setCart] = useState<Cart | null>(null);
  const [order, setOrder] = useState<Order | null>(null);
  const [updates, setUpdates] = useState<{ after: number; text: string }[]>([]); // status changes pushed into the chat
  const [drawer, setDrawer] = useState(false);
  const [aloud, setAloud] = useState(false);
  const [chips, setChips] = useState<string[]>([]);
  const bottom = useRef<HTMLDivElement>(null);
  const count = useRef(0);

  const { messages, sendMessage, status, error, stop } = useChat({
    transport,
    onFinish: ({ message }) => {
      if (aloud) speak(textOf(message));
    },
  });
  const busy = status === "submitted" || status === "streaming";

  const say = useCallback(
    (text: string) => {
      if (!text.trim() || busy) return;
      void sendMessage({ text: text.trim() });
      setInput("");
      setDrawer(false);
    },
    [busy, sendMessage],
  );
  const voice = useVoice(say);

  const refresh = useCallback(async () => {
    const [c, o] = await Promise.all([api<Cart>("/api/v1/cart"), api<Order[]>("/api/v1/orders")]);
    setCart(c);
    setOrder((now) => (o[0] && (o[0].order_id !== now?.order_id || o[0].status !== now.status) ? o[0] : now));
  }, []);

  // Load the cart on open, and again after every finished tool call that can change it.
  const cartCalls = messages
    .flatMap((m) => m.parts)
    .filter((p) => p.type === "dynamic-tool" && CART_TOOLS.has(p.toolName) && p.state === "output-available").length;
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- state is set after the fetch, not during the effect
    refresh().catch(() => {});
  }, [cartCalls, refresh]);

  // The time of day is only known in the browser, so set the ideas after the first render.
  useEffect(() => {
    const t = setTimeout(() => setChips(ideas()), 0);
    return () => clearTimeout(t);
  }, []);

  useEffect(() => {
    count.current = messages.length;
    bottom.current?.scrollIntoView({ block: "end" });
  }, [messages, updates]);

  // Live tracking: the server pushes each status change over SSE.
  const liveId = order && order.status !== "DELIVERED" && order.status !== "CANCELLED" ? order.order_id : null;
  const seen = useRef("");
  useEffect(() => {
    if (!liveId) return;
    const source = new EventSource(`/api/orders/stream?id=${encodeURIComponent(liveId)}`);
    source.onmessage = (e) => {
      const next = JSON.parse(e.data) as Order;
      setOrder(next);
      const key = `${next.order_id}:${next.status}`;
      // Skip the first message (we already know that status) and repeats after a reconnect.
      if (seen.current.startsWith(next.order_id) && seen.current !== key)
        setUpdates((u) => [...u, { after: count.current, text: `${STATUS_TEXT[next.status]}: ${next.restaurant.name}` }]);
      seen.current = key;
      if (next.status === "DELIVERED" || next.status === "CANCELLED") source.close();
    };
    return () => source.close();
  }, [liveId]);

  const side = (
    <div className="space-y-4">
      {order && <Tracker order={order} onChange={setOrder} />}
      <section className="rounded-xl border border-line bg-card p-4">
        <h2 className="mb-2 font-display text-lg font-bold">Your cart</h2>
        <CartPanel cart={cart} onChange={setCart} onSay={say} busy={busy} />
      </section>
    </div>
  );
  const pushed = (after: number) =>
    updates
      .filter((u) => u.after === after)
      .map((u) => (
        <p key={u.text} role="status" className="mx-auto w-fit rounded-full border border-line bg-card px-3 py-1 text-sm">
          {u.text}
        </p>
      ));

  return (
    <div className="mx-auto flex h-dvh max-w-6xl flex-col">
      <header className="flex items-center gap-3 px-4 py-3">
        <span className="font-display text-xl font-bold text-leaf">Twiggy Genie</span>
        <Link href="/profile" className="ml-auto truncate text-sm font-medium underline decoration-line underline-offset-4 hover:decoration-leaf">
          {profile.name || "Profile"}
        </Link>
        <button
          className="text-sm text-soft hover:text-ink"
          onClick={async () => {
            await api("/api/auth/logout", "POST", {});
            router.refresh();
          }}
        >
          Log out
        </button>
        <button className="btn-quiet lg:hidden" aria-expanded={drawer} onClick={() => setDrawer(!drawer)}>
          Cart{cart?.item_count ? ` (${cart.item_count})` : ""}
        </button>
      </header>

      <div className="relative flex min-h-0 flex-1 gap-5 lg:px-4">
        <main className="flex min-w-0 flex-1 flex-col">
          <div className="flex-1 space-y-5 overflow-y-auto px-4 py-4">
            {messages.length === 0 && (
              <div className="pt-[8vh]">
                <h1 className="max-w-md font-display text-3xl font-bold text-balance md:text-4xl">What do you feel like eating{profile.name ? `, ${profile.name}` : ""}?</h1>
                <p className="mt-3 max-w-md text-soft">
                  {profile.city}, {profile.diet === "nonveg" ? "non-veg" : profile.diet}
                  {profile.allergens.length > 0 && `, avoiding ${profile.allergens.join(", ").replace(/_/g, " ")}`}. Genie never adds a dish that breaks these.
                </p>
                <div className="mt-6 flex flex-wrap gap-2">
                  {chips.map((c) => (
                    <button key={c} className="btn-quiet" onClick={() => say(c)}>
                      {c}
                    </button>
                  ))}
                </div>
              </div>
            )}
            {pushed(0)}
            {messages.map((m, i) => (
              <div key={m.id} className="space-y-3">
                {m.role === "user" ? (
                  <p className="ml-auto w-fit max-w-[85%] rounded-2xl rounded-br-sm bg-sprout px-4 py-2.5">{textOf(m)}</p>
                ) : (
                  <Reply message={m} live={i === messages.length - 1 && !busy} onSay={say} />
                )}
                {pushed(i + 1)}
              </div>
            ))}
            {status === "submitted" && <p className="typing text-sm text-soft">Genie is thinking...</p>}
            {error && (
              <p role="alert" className="rounded-lg border border-chilli/40 bg-card px-3 py-2 text-sm text-chilli">
                {readError(error)}
              </p>
            )}
            <div ref={bottom} />
          </div>

          <form
            className="flex items-end gap-2 px-4 pt-2 pb-4"
            onSubmit={(e) => {
              e.preventDefault();
              say(input);
            }}
          >
            <input
              value={input}
              onChange={(e) => setInput(e.target.value)}
              maxLength={1000}
              aria-label="Message Genie"
              placeholder={voice.listening ? "Listening..." : "Message Genie"}
              className="min-w-0 flex-1 rounded-xl border border-line bg-white px-4 py-3 text-base"
            />
            {voice.supported && (
              <button type="button" aria-pressed={voice.listening} disabled={busy} onClick={voice.toggle} className={`rounded-xl border px-3 py-3 font-medium ${voice.listening ? "border-chilli bg-chilli text-white" : "border-line bg-white"}`}>
                {voice.listening ? "Stop" : "Speak"}
              </button>
            )}
            {busy ? (
              <button type="button" className="btn rounded-xl py-3" onClick={() => stop()}>
                Stop
              </button>
            ) : (
              <button className="btn rounded-xl py-3" disabled={!input.trim()}>
                Send
              </button>
            )}
          </form>
          {voice.supported && (
            <label className="-mt-2 flex items-center gap-2 px-5 pb-3 text-sm text-soft">
              <input type="checkbox" checked={aloud} onChange={(e) => setAloud(e.target.checked)} className="accent-leaf" />
              Read replies aloud
            </label>
          )}
        </main>

        <aside className="hidden w-80 shrink-0 overflow-y-auto py-4 lg:block">{side}</aside>
        {drawer && <aside className="absolute inset-0 z-10 overflow-y-auto bg-paper p-4 lg:hidden">{side}</aside>}
      </div>
    </div>
  );
}

function Reply({ message, live, onSay }: { message: UIMessage; live: boolean; onSay: (t: string) => void }) {
  // Only the last preview in a message can still be confirmed.
  const tools = message.parts.filter((p): p is DynamicToolUIPart => p.type === "dynamic-tool");
  const lastPreview = tools.findLast((t) => t.toolName === "preview_order" && toolResult(t) && !toolResult(t)!.failed);
  return (
    <div className="max-w-2xl space-y-3">
      {message.parts.map((p, i) => {
        if (p.type === "text" && p.text.trim()) return <p key={i} className="leading-relaxed whitespace-pre-wrap">{p.text}</p>;
        if (p.type === "dynamic-tool") return <ToolCard key={p.toolCallId} part={p} live={live && (p.toolName !== "preview_order" || p === lastPreview)} onSay={onSay} />;
        return null;
      })}
    </div>
  );
}

/** Our API sends errors as JSON; streamed errors arrive as plain text. */
function readError(e: Error): string {
  try {
    return JSON.parse(e.message).message ?? "Something went wrong. Try again.";
  } catch {
    return e.message || "Something went wrong. Try again.";
  }
}
