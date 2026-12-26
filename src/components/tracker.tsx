"use client";
// The live order card. It sits in the chat where the order was placed and moves by itself as the server pushes status changes.
import { useState } from "react";
import { DishTile, Icon } from "./marks";
import { api, type Order } from "./types";

const STEPS = [
  ["PLACED", "Placed"],
  ["ACCEPTED", "Accepted"],
  ["PREPARING", "Cooking"],
  ["OUT_FOR_DELIVERY", "On the way"],
  ["DELIVERED", "Delivered"],
] as const;

const HEADLINE: Record<string, string> = {
  PLACED: "Order placed",
  ACCEPTED: "The restaurant said yes",
  PREPARING: "Your food is being cooked",
  OUT_FOR_DELIVERY: "Your food is on the way",
  DELIVERED: "Delivered. Enjoy your meal!",
  CANCELLED: "Order cancelled",
};

export function Tracker({ order, onChange, compact = false }: { order: Order; onChange: (o: Order) => void; compact?: boolean }) {
  const [error, setError] = useState("");
  const at = STEPS.findIndex(([s]) => s === order.status);
  const cancelled = order.status === "CANCELLED";
  const done = order.status === "DELIVERED";
  return (
    <section className="pop overflow-hidden rounded-2xl border border-line bg-card">
      <div className={`px-5 py-4 text-white ${cancelled ? "bg-soft" : "bg-leaf"}`}>
        <p aria-live="polite" className="font-display text-xl leading-tight font-bold">
          {HEADLINE[order.status]}
        </p>
        <p className="mt-0.5 text-sm text-sprout">
          {cancelled || done ? order.restaurant.name : order.eta_remaining_minutes > 0 ? `About ${order.eta_remaining_minutes} min left, from ${order.restaurant.name}` : `Arriving any moment, from ${order.restaurant.name}`}
        </p>
      </div>

      {!cancelled && (
        <ol className="grid grid-cols-5 px-2 pt-5 pb-4" aria-label="Order progress">
          {STEPS.map(([status, label], i) => {
            const past = i < at || done;
            const now = i === at && !done;
            return (
              <li key={status} aria-current={now ? "step" : undefined} className="relative flex flex-col items-center gap-1.5 text-center">
                {i > 0 && (
                  <span className="absolute top-[1.125rem] right-1/2 h-1 w-full -translate-y-1/2 bg-line">
                    <span className={`block h-full bg-leaf transition-[width] duration-700 ${i <= at ? "w-full" : "w-0"}`} />
                  </span>
                )}
                <span
                  className={`relative z-10 grid size-9 place-items-center rounded-full transition-colors duration-500 ${
                    now ? "pulse bg-haldi text-ink" : past ? "bg-leaf text-white" : "border-2 border-line bg-card text-soft"
                  }`}
                >
                  <Icon name={past && !done ? "check" : status} />
                </span>
                <span className={`text-xs leading-tight ${now ? "font-bold" : past ? "font-medium" : "text-soft"}`}>{label}</span>
              </li>
            );
          })}
        </ol>
      )}

      {!compact && (
        <div className="border-t border-dashed border-line px-5 py-4">
          <ul className="space-y-2.5">
            {order.items.map((i) => (
              <li key={i.dish_id} className="flex items-center gap-3 text-sm">
                <DishTile name={i.name} className="size-10 text-xl" />
                <span className="flex-1 leading-snug">
                  <span className="font-semibold">{i.name}</span>
                  <span className="block text-soft">
                    {i.qty} × ₹{i.unit_price}
                  </span>
                </span>
                <span className="font-semibold tabular-nums">₹{i.line_total}</span>
              </li>
            ))}
          </ul>
          <p className="mt-3 flex justify-between border-t border-line pt-3 font-bold">
            <span>Total</span>
            <span className="tabular-nums">₹{order.total}</span>
          </p>
          <p className="mt-1 text-xs text-soft">
            To {order.delivery_address.line}, {order.delivery_address.city}
          </p>
        </div>
      )}
      {order.can_cancel && (
        <button
          className="px-5 pb-4 text-sm font-medium text-chilli underline underline-offset-4"
          onClick={() =>
            api<Order>(`/api/v1/orders/${order.order_id}/cancel`, "POST")
              .then(onChange)
              .catch((e: Error) => setError(e.message))
          }
        >
          Cancel order
        </button>
      )}
      {error && <p className="px-5 pb-4 text-sm text-chilli">{error}</p>}
    </section>
  );
}
