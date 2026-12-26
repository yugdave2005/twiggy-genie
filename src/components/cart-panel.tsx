"use client";
// The live cart, plus tracking for the latest order. Buttons here call the REST API, which applies the same rules as Genie.
import { useState } from "react";
import { DietMark } from "./marks";
import { api, type Cart, type Order } from "./types";

export function CartPanel({ cart, onChange, onSay, busy }: { cart: Cart | null; onChange: (c: Cart) => void; onSay: (t: string) => void; busy: boolean }) {
  const [error, setError] = useState("");

  async function setQty(dish_id: string, quantity: number) {
    try {
      onChange(await api<Cart>("/api/v1/cart", "PUT", { dish_id, quantity, mode: "set" }));
      setError("");
    } catch (e) {
      setError((e as Error).message);
    }
  }

  if (!cart) return <p className="text-sm text-soft">Loading your cart...</p>;
  if (!cart.items.length) return <p className="text-sm text-soft">Your cart is empty. Ask Genie for something, and it will show up here.</p>;
  return (
    <div>
      <p className="font-semibold">{cart.restaurant?.name}</p>
      <ul className="mt-3 space-y-3">
        {cart.items.map((i) => (
          <li key={i.dish_id} className="flex items-center gap-2 text-sm">
            <DietMark type={i.veg_type} />
            <span className="min-w-0 flex-1 leading-snug">
              {i.name}
              <span className="block text-soft tabular-nums">₹{i.line_total}</span>
            </span>
            <span className="flex items-center rounded-lg border border-line">
              <button aria-label={`One less ${i.name}`} className="size-9" disabled={busy} onClick={() => setQty(i.dish_id, i.qty - 1)}>
                −
              </button>
              <span className="w-5 text-center font-semibold tabular-nums">{i.qty}</span>
              <button aria-label={`One more ${i.name}`} className="size-9" disabled={busy} onClick={() => setQty(i.dish_id, i.qty + 1)}>
                +
              </button>
            </span>
          </li>
        ))}
      </ul>
      <p className="mt-4 flex justify-between border-t border-line pt-3 font-bold">
        <span>Total</span>
        <span className="tabular-nums">₹{cart.total}</span>
      </p>
      {cart.eta_minutes != null && <p className="text-sm text-soft">About {cart.eta_minutes} min</p>}
      {[...cart.warnings, error].filter(Boolean).map((w) => (
        <p key={w} className="mt-2 rounded-lg bg-haldi/25 px-3 py-2 text-sm">
          {w}
        </p>
      ))}
      <button className="btn mt-4 w-full" disabled={busy} onClick={() => onSay("Show me the order summary for my cart")}>
        Review order
      </button>
    </div>
  );
}

const STEPS = ["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED"];
export const STATUS_TEXT: Record<string, string> = {
  PLACED: "Order placed",
  ACCEPTED: "Restaurant accepted",
  PREPARING: "Being prepared",
  OUT_FOR_DELIVERY: "Out for delivery",
  DELIVERED: "Delivered",
  CANCELLED: "Cancelled",
};

export function Tracker({ order, onChange }: { order: Order; onChange: (o: Order) => void }) {
  const [error, setError] = useState("");
  const at = STEPS.indexOf(order.status);
  return (
    <section className="rounded-xl border border-line bg-card p-4">
      <h2 className="font-display text-lg font-bold">{STATUS_TEXT[order.status]}</h2>
      <p className="text-sm text-soft">
        {order.restaurant.name}, ₹{order.total}
      </p>
      {order.status !== "CANCELLED" && (
        <ol className="mt-3 flex gap-1" aria-label={`Step ${at + 1} of 5`}>
          {STEPS.map((s, i) => (
            <li key={s} className={`h-1.5 flex-1 rounded-full ${i <= at ? "bg-leaf" : "bg-line"}`} />
          ))}
        </ol>
      )}
      {order.can_cancel && (
        <button
          className="mt-3 text-sm font-medium text-chilli underline underline-offset-4"
          onClick={() =>
            api<Order>(`/api/v1/orders/${order.order_id}/cancel`, "POST")
              .then(onChange)
              .catch((e: Error) => setError(e.message))
          }
        >
          Cancel order
        </button>
      )}
      {error && <p className="mt-2 text-sm text-chilli">{error}</p>}
    </section>
  );
}
