"use client";
// The main screen: chat on the left, live cart and order tracking on the right (a drawer on phones).
import { useChat } from "@ai-sdk/react";
import type { UIMessage } from "ai";
import { DefaultChatTransport } from "ai/ui";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { CartPanel } from "./cart-panel";
import { Avatar, Icon } from "./marks";
import { Reply } from "./reply";
import { dishesFor } from "./stage/dishes";
import { DishStage } from "./stage/dish-stage";
import { Tracker } from "./tracker";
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
  const [dishes] = useState(() => dishesFor(profile));
  const [cart, setCart] = useState<Cart | null>(null);
  const [order, setOrder] = useState<Order | null>(null);
  const [drawer, setDrawer] = useState(false);
  const [aloud, setAloud] = useState(false);
  const [chips, setChips] = useState<string[]>([]);
  const bottom = useRef<HTMLDivElement>(null);

  const { messages, sendMessage, status, error, stop, regenerate } = useChat({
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
    if (messages.length) bottom.current?.scrollIntoView({ block: "end" });
  }, [messages, status]);

  // Live tracking: the server pushes each status change over SSE.
  const liveId = order && order.status !== "DELIVERED" && order.status !== "CANCELLED" ? order.order_id : null;
  useEffect(() => {
    if (!liveId) return;
    const source = new EventSource(`/api/orders/stream?id=${encodeURIComponent(liveId)}`);
    source.onmessage = (e) => setOrder(JSON.parse(e.data) as Order); // the card in the chat redraws itself
    return () => source.close();
  }, [liveId]);

  // The chat already shows this order's card if it was placed here; the side panel is for after a reload.
  const inChat = messages.some((m) => m.parts.some((p) => p.type === "dynamic-tool" && p.toolName === "place_order" && p.state === "output-available"));

  const side = (
    <div className="space-y-4">
      {liveId && order && !inChat && <Tracker order={order} onChange={setOrder} compact />}
      <section className="rounded-xl border border-line bg-card p-4">
        <h2 className="mb-2 font-display text-lg font-bold">Your cart</h2>
        <CartPanel cart={cart} onChange={setCart} onSay={say} busy={busy} />
      </section>
    </div>
  );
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
          <div className="flex-1 space-y-6 overflow-y-auto px-4 py-4">
            {messages.length === 0 && (
              <div className="flex min-h-full flex-col gap-4">
                <div>
                  <h1 className="font-display text-3xl leading-tight font-bold text-balance md:text-4xl">What do you feel like eating{profile.name ? `, ${profile.name}` : ""}?</h1>
                  <p className="mt-1 text-soft">
                    {profile.city}, {profile.diet === "nonveg" ? "non-veg" : profile.diet}
                    {profile.allergens.length > 0 && `, avoiding ${profile.allergens.join(", ").replace(/_/g, " ")}`}. Genie never adds a dish that breaks these.
                  </p>
                </div>
                {dishes.length > 0 && (
                  <DishStage
                    dishes={dishes}
                    className="stage min-h-[26rem] flex-1 rounded-3xl"
                    action={(d) => (
                      <button className="shrink-0 rounded-full bg-white px-6 py-3 font-semibold text-ink transition-colors hover:bg-ink hover:text-white" onClick={() => say(d.ask)}>
                        Get me this
                      </button>
                    )}
                  />
                )}
                <div className="flex flex-wrap gap-2">
                  {chips.map((c) => (
                    <button key={c} className="btn-quiet rounded-full" onClick={() => say(c)}>
                      {c}
                    </button>
                  ))}
                </div>
              </div>
            )}
            {messages.map((m, i) => (
              <div key={m.id} className="space-y-3">
                {m.role === "user" ? (
                  <p className="ml-auto w-fit max-w-[85%] rounded-2xl rounded-br-sm bg-sprout px-4 py-2.5">{textOf(m)}</p>
                ) : (
                  <Reply message={m} live={i === messages.length - 1 && !busy} working={i === messages.length - 1 && busy} order={order} onOrder={setOrder} onSay={say} />
                )}
              </div>
            ))}
            {status === "submitted" && (
              <p className="flex items-center gap-3 text-sm text-soft">
                <Avatar /> <span className="typing">Genie is thinking...</span>
              </p>
            )}
            {error && (
              <div role="alert" className="flex max-w-md items-center gap-3 rounded-2xl border border-line bg-card px-4 py-3 text-sm">
                <span className="flex-1">{readError(error)}</span>
                <button className="btn-quiet shrink-0" onClick={() => void regenerate()}>
                  Try again
                </button>
              </div>
            )}
            <div ref={bottom} />
          </div>

          <form
            className="mx-4 mt-2 mb-3 flex items-center gap-1 rounded-2xl border border-line bg-white p-1.5 focus-within:border-leaf"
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
              className="min-w-0 flex-1 bg-transparent px-3 py-2 text-base outline-none!"
            />
            {voice.supported && (
              <button
                type="button"
                aria-label={voice.listening ? "Stop listening" : "Speak your order"}
                aria-pressed={voice.listening}
                disabled={busy}
                onClick={voice.toggle}
                className={`grid size-11 place-items-center rounded-xl ${voice.listening ? "bg-chilli text-white" : "text-soft hover:bg-paper"}`}
              >
                <Icon name="mic" />
              </button>
            )}
            {busy ? (
              <button type="button" aria-label="Stop" className="grid size-11 place-items-center rounded-xl bg-leaf text-white" onClick={() => stop()}>
                <Icon name="stop" />
              </button>
            ) : (
              <button aria-label="Send" className="grid size-11 place-items-center rounded-xl bg-leaf text-white hover:bg-leaf-dark" disabled={!input.trim()}>
                <Icon name="send" />
              </button>
            )}
          </form>
          {voice.supported && (
            <label className="-mt-1 flex items-center gap-2 px-5 pb-3 text-sm text-soft">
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

/** Our API sends errors as JSON; streamed errors arrive as plain text. */
function readError(e: Error): string {
  try {
    return JSON.parse(e.message).message ?? "Something went wrong. Try again.";
  } catch {
    return e.message || "Something went wrong. Try again.";
  }
}
