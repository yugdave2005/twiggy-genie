"use client";
// Shows one tool call: a one-line trace that opens to the raw input and result, and a proper view for the useful ones.
import type { DynamicToolUIPart } from "ai";
import { DietMark, Spice } from "./marks";
import type { Dish, Order, Preview, SearchResult } from "./types";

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

/** The tool's JSON result, or null while it is still running. */
export function toolResult(part: DynamicToolUIPart): { data: Record<string, unknown>; failed: boolean } | null {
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

export function ToolCard({ part, live, onSay }: { part: DynamicToolUIPart; live: boolean; onSay: (text: string) => void }) {
  const result = toolResult(part);
  const [doing, done] = LABELS[part.toolName] ?? [part.toolName, part.toolName];
  return (
    <div className="space-y-2">
      <details className="group text-sm">
        <summary className="flex w-fit cursor-pointer list-none items-center gap-2 text-soft hover:text-ink">
          <span className={`size-2 rounded-full ${!result ? "typing bg-haldi" : result.failed ? "bg-chilli" : "bg-leaf"}`} />
          {!result ? `${doing}...` : result.failed ? `${doing}: not allowed` : done}
          <span className="text-xs underline underline-offset-2 opacity-70 group-open:hidden">details</span>
        </summary>
        <div className="mt-2 space-y-2 rounded-lg border border-line bg-card p-3 text-xs">
          <p className="font-semibold">{part.toolName}</p>
          <pre className="overflow-x-auto whitespace-pre-wrap">{JSON.stringify(part.input ?? {}, null, 1)}</pre>
          {result && <pre className="max-h-56 overflow-auto border-t border-line pt-2 whitespace-pre-wrap">{JSON.stringify(result.data, null, 1)}</pre>}
        </div>
      </details>
      {result?.failed && <p className="text-sm text-chilli">{String(result.data.message ?? "This step failed.")}</p>}
      {result && !result.failed && part.toolName === "search_restaurants" && (
        <Results data={result.data as unknown as SearchResult} live={live} onSay={onSay} />
      )}
      {result && !result.failed && part.toolName === "preview_order" && (
        <Receipt data={result.data as unknown as Preview} live={live} onSay={onSay} />
      )}
      {result && !result.failed && part.toolName === "place_order" && (
        <p className="w-fit rounded-lg bg-leaf px-3 py-2 text-sm font-semibold text-white">Order placed. ₹{(result.data as unknown as Order).total}</p>
      )}
    </div>
  );
}

function Results({ data, live, onSay }: { data: SearchResult; live: boolean; onSay: (text: string) => void }) {
  const rows = data.restaurants.flatMap((r) => r.matching_dishes.slice(0, 2).map((d) => ({ d, r }))).slice(0, 6);
  if (!rows.length) return null;
  return (
    <ul className="-mx-4 flex snap-x gap-2 overflow-x-auto px-4 pb-1 md:mx-0 md:px-0">
      {rows.map(({ d, r }: { d: Dish; r: { name: string } }) => (
        <li key={d.id} className="flex w-44 shrink-0 snap-start flex-col rounded-xl border border-line bg-card p-3">
          <span className="flex items-center gap-2">
            <DietMark type={d.veg_type} />
            <Spice level={d.spice_level} />
          </span>
          <span className="mt-1.5 leading-snug font-semibold">{d.name}</span>
          <span className="text-xs text-soft">{r.name}</span>
          <span className="mt-auto flex items-end justify-between pt-2">
            <span className="text-sm">
              <b>₹{d.price}</b>
              <span className="block text-xs text-soft">about {d.eta_minutes} min</span>
            </span>
            {live && (
              <button className="rounded-lg border border-leaf px-2.5 py-1 text-sm font-semibold text-leaf hover:bg-leaf hover:text-white" onClick={() => onSay(`Add one ${d.name} (${d.id}) from ${r.name}`)}>
                Add
              </button>
            )}
          </span>
        </li>
      ))}
    </ul>
  );
}

function Receipt({ data, live, onSay }: { data: Preview; live: boolean; onSay: (text: string) => void }) {
  const high = data.needs_high_value_confirmation;
  return (
    <div className="max-w-sm">
      <div className="receipt rounded-t-xl bg-card px-4 pt-4 pb-6">
        <p className="font-display text-lg font-bold">{data.restaurant.name}</p>
        <ul className="mt-2 space-y-1 text-sm">
          {data.items.map((i) => (
            <li key={i.dish_id} className="flex justify-between gap-3">
              <span>
                {i.qty} × {i.name}
              </span>
              <span className="tabular-nums">₹{i.line_total}</span>
            </li>
          ))}
        </ul>
        <p className="mt-3 flex justify-between border-t border-dashed border-line pt-3 font-bold">
          <span>Total</span>
          <span className="tabular-nums">₹{data.total}</span>
        </p>
        <p className="mt-2 text-sm text-soft">
          About {data.eta_minutes} min to {data.delivery_address.line}, {data.delivery_address.city}
        </p>
        {data.notes.map((n) => (
          <p key={n} className="mt-2 text-xs text-soft">
            {n}
          </p>
        ))}
      </div>
      {live && (
        <div className="mt-2 flex gap-2">
          <button className="btn flex-1" onClick={() => onSay(high ? `Yes, ₹${data.total} is fine` : "Yes, place the order")}>
            {high ? `Yes, ₹${data.total} is fine` : "Confirm order"}
          </button>
          <button className="btn-quiet" onClick={() => onSay("Not yet, I want to change something")}>
            Change
          </button>
        </div>
      )}
    </div>
  );
}
