"use client";
// One Genie reply: a one-line trace of what it did, its words, then at most one main card (receipt or live order).
// Older receipts and dish suggestions fold away, so only the newest decision takes up space.
import type { DynamicToolUIPart, UIMessage } from "ai";
import { Avatar, DietMark, DishTile, Spice } from "./marks";
import { RichText } from "./rich-text";
import { Tracker } from "./tracker";
import type { Order, Preview, SearchResult } from "./types";

const LABELS: Record<string, [doing: string, done: string]> = {
  search_restaurants: ["Searching restaurants", "Searched restaurants"],
  get_menu: ["Opening the menu", "Read the menu"],
  add_to_cart: ["Updating your cart", "Updated your cart"],
  view_cart: ["Checking your cart", "Checked your cart"],
  preview_order: ["Preparing the summary", "Prepared the summary"],
  place_order: ["Placing the order", "Placed the order"],
  track_order: ["Checking your order", "Checked your order"],
  cancel_order: ["Cancelling the order", "Cancelled the order"],
};

type McpResult = { isError?: boolean; structuredContent?: unknown; content?: { type: string; text?: string }[] };
type Result = { data: Record<string, unknown>; failed: boolean };

/** The tool's JSON result, or null while it is still running. */
function toolResult(part: DynamicToolUIPart): Result | null {
  if (part.state === "output-error") return { data: { message: part.errorText }, failed: true };
  if (part.state !== "output-available") return null;
  const out = part.output as McpResult;
  let data = out.structuredContent;
  if (!data) {
    try {
      data = JSON.parse(out.content?.[0]?.text ?? "{}");
    } catch {
      data = { message: out.content?.[0]?.text };
    }
  }
  return { data: data as Record<string, unknown>, failed: Boolean(out.isError) };
}

type Props = { message: UIMessage; live: boolean; working: boolean; order: Order | null; onOrder: (o: Order) => void; onSay: (text: string) => void };

export function Reply({ message, live, working, order, onOrder, onSay }: Props) {
  const calls = message.parts.filter((p): p is DynamicToolUIPart => p.type === "dynamic-tool").map((part) => ({ part, result: toolResult(part) }));
  const text = message.parts.map((p) => (p.type === "text" ? p.text : "")).filter((t) => t.trim()).join("\n");
  const last = <T,>(name: string) => calls.findLast((c) => c.part.toolName === name && c.result && !c.result.failed)?.result?.data as T | undefined;

  const placed = last<Order>("place_order");
  const tracked = last<Order>("track_order") ?? last<Order>("cancel_order");
  const preview = last<Preview>("preview_order");
  const search = last<SearchResult>("search_restaurants");
  const shown = placed ?? tracked;

  return (
    <div className="flex gap-3">
      <Avatar />
      <div className="min-w-0 flex-1 space-y-3 pt-1">
        {calls.length > 0 && <Trace calls={calls} working={working} />}
        {text && <RichText text={text} />}
        {shown ? (
          <div className="max-w-md">
            <Tracker order={order?.order_id === shown.order_id ? order : shown} onChange={onOrder} />
          </div>
        ) : preview ? (
          live ? (
            <Receipt data={preview} onSay={onSay} />
          ) : (
            <p className="w-fit rounded-xl border border-line bg-card px-3 py-2 text-sm text-soft">
              {preview.items.map((i) => `${i.qty} × ${i.name}`).join(", ")} <b className="text-ink">₹{preview.total}</b>
            </p>
          )
        ) : null}
        {live && !shown && search && <Options data={search} chosen={preview?.items.map((i) => i.dish_id) ?? []} onSay={onSay} />}
      </div>
    </div>
  );
}

/** Every tool call on one line. Opens to show each call's input and result. */
function Trace({ calls, working }: { calls: { part: DynamicToolUIPart; result: Result | null }[]; working: boolean }) {
  const running = working ? calls.find((c) => !c.result) : undefined;
  const refused = calls.filter((c) => c.result?.failed).length;
  const name = (part: DynamicToolUIPart, i: 0 | 1) => LABELS[part.toolName]?.[i] ?? part.toolName;
  const summary = running
    ? `${name(running.part, 0)}...`
    : `${name(calls.at(-1)!.part, 1)}${calls.length > 1 ? `, ${calls.length} steps` : ""}${refused ? `, ${refused} refused by safety checks` : ""}`;
  return (
    <details className="group text-sm">
      <summary className="flex w-fit cursor-pointer list-none items-center gap-2 text-soft hover:text-ink">
        <span className={`size-2 rounded-full ${running ? "typing bg-haldi" : refused ? "bg-chilli" : "bg-leaf"}`} />
        {summary}
        <svg viewBox="0 0 12 12" className="size-3 transition-transform group-open:rotate-180" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden>
          <path d="M2.5 4.5 6 8l3.5-3.5" />
        </svg>
      </summary>
      <ol className="mt-2 divide-y divide-line rounded-xl border border-line bg-card">
        {calls.map(({ part, result }) => (
          <li key={part.toolCallId} className="px-3 py-2">
            <details>
              <summary className="flex cursor-pointer list-none items-center gap-2">
                <span className={`size-1.5 rounded-full ${!result ? "bg-haldi" : result.failed ? "bg-chilli" : "bg-leaf"}`} />
                <code className="text-xs font-semibold">{part.toolName}</code>
                {result?.failed && <span className="truncate text-xs text-chilli">{String(result.data.message ?? "Failed")}</span>}
              </summary>
              <pre className="mt-2 max-h-56 overflow-auto rounded-lg bg-paper p-2 text-xs whitespace-pre-wrap">
                {JSON.stringify({ input: part.input ?? {}, result: result?.data }, null, 1)}
              </pre>
            </details>
          </li>
        ))}
      </ol>
    </details>
  );
}

function Receipt({ data, onSay }: { data: Preview; onSay: (text: string) => void }) {
  const high = data.needs_high_value_confirmation;
  return (
    <div className="pop max-w-md">
      <div className="receipt rounded-t-2xl bg-card px-5 pt-4 pb-7">
        <div className="flex items-start justify-between gap-3">
          <p className="font-display text-xl leading-tight font-bold">{data.restaurant.name}</p>
          <span className="shrink-0 rounded-full bg-sprout px-2.5 py-1 text-xs font-semibold text-leaf-dark">about {data.eta_minutes} min</span>
        </div>
        <ul className="mt-4 space-y-3">
          {data.items.map((i) => (
            <li key={i.dish_id} className="flex items-center gap-3">
              <DishTile name={i.name} className="size-12 text-2xl" />
              <span className="flex-1 leading-snug">
                <span className="font-semibold">{i.name}</span>
                <span className="block text-sm text-soft">
                  {i.qty} × ₹{i.unit_price}
                </span>
              </span>
              <span className="font-semibold tabular-nums">₹{i.line_total}</span>
            </li>
          ))}
        </ul>
        <p className="mt-4 flex items-baseline justify-between border-t border-dashed border-line pt-3">
          <span className="font-semibold">Total</span>
          <span className="font-display text-2xl font-bold tabular-nums">₹{data.total}</span>
        </p>
        <p className="mt-1 text-sm text-soft">
          To {data.delivery_address.line}, {data.delivery_address.city}
        </p>
        {data.notes.map((n) => (
          <p key={n} className="mt-2 text-xs text-soft">
            {n}
          </p>
        ))}
      </div>
      <div className="mt-2 flex gap-2">
        <button className="btn flex-1 rounded-xl py-3" onClick={() => onSay(high ? `Yes, ₹${data.total} is fine` : "Yes, place the order")}>
          {high ? `Yes, ₹${data.total} is fine` : `Confirm order, ₹${data.total}`}
        </button>
      </div>
      <div className="mt-2 flex flex-wrap gap-2">
        {[...(data.items.every((i) => i.qty === 1) ? ["Make it two"] : []), "Something less spicy", "Something cheaper"].map((t) => (
          <button key={t} className="btn-quiet rounded-full py-1.5" onClick={() => onSay(t)}>
            {t}
          </button>
        ))}
      </div>
    </div>
  );
}

function Options({ data, chosen, onSay }: { data: SearchResult; chosen: string[]; onSay: (text: string) => void }) {
  const rows = data.restaurants.flatMap((r) => r.matching_dishes.filter((d) => !chosen.includes(d.id)).slice(0, 1).map((d) => ({ d, r }))).slice(0, 5);
  if (!rows.length) return null;
  return (
    <div>
      {chosen.length > 0 && <p className="mb-2 text-sm font-medium text-soft">Or try one of these</p>}
      <ul className="flex snap-x gap-3 overflow-x-auto pb-2">
        {rows.map(({ d, r }) => (
          <li key={d.id} className="flex w-40 shrink-0 snap-start flex-col overflow-hidden rounded-2xl border border-line bg-card">
            <DishTile name={d.name} className="h-20 rounded-none! text-4xl" />
            <span className="flex flex-1 flex-col p-3">
              <span className="flex items-center gap-2">
                <DietMark type={d.veg_type} />
                <Spice level={d.spice_level} />
              </span>
              <span className="mt-1.5 text-sm leading-snug font-semibold">{d.name}</span>
              <span className="text-xs text-soft">
                {r.name}, {d.eta_minutes} min
              </span>
              <span className="mt-auto flex items-center justify-between pt-2">
                <b>₹{d.price}</b>
                <button className="rounded-lg bg-sprout px-3 py-1 text-sm font-semibold text-leaf-dark hover:bg-leaf hover:text-white" onClick={() => onSay(`${chosen.length ? "Instead, get me" : "Add"} one ${d.name} (${d.id}) from ${r.name}`)}>
                  {chosen.length ? "Pick" : "Add"}
                </button>
              </span>
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

