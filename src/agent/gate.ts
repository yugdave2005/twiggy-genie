// Genie's confirmation gate, in code. The LLM can ASK to place an order; these checks decide.
// An order goes through only if (1) the user's latest message is a clear yes and
// (2) the confirmation id was shown in an EARLIER turn, so preview and place can never happen in one go.
// The commerce layer then checks the id itself (owner, expiry, unchanged cart).
import type { ModelMessage } from "ai";

const YES =
  /\b(yes|yeah|yep|yup|sure|ok|okay|confirm|confirmed|go ahead|proceed|do it|place (it|order|the order)|order (it|kar do|kardo)|haa+n?|han|ha ji|haan ji|ji|theek hai|thik hai|kar do|kardo|manga do)\b|हाँ|हां|ठीक है|कर दो/i;
const NOT_YES = /\?|\b(no|nope|not|don'?t|wait|stop|cancel|change|instead|swap|remove|nahi|nahin|nai|mat|ruko)\b|नहीं|मत|रुको/i;

export function isYes(text: string): boolean {
  return YES.test(text) && !NOT_YES.test(text);
}

export function lastUserText(history: ModelMessage[]): string {
  const last = history.findLast((m) => m.role === "user");
  if (!last) return "";
  return typeof last.content === "string" ? last.content : last.content.map((p) => (p.type === "text" ? p.text : "")).join(" ");
}

/** Everything tools returned in earlier turns, as one string. */
const earlierResults = (history: ModelMessage[]) => JSON.stringify(history.filter((m) => m.role === "tool"));

/** Null if place_order may run, otherwise the reason it may not. */
export function placeOrderBlock(history: ModelMessage[], confirmationId: string): string | null {
  if (!confirmationId || !earlierResults(history).includes(confirmationId))
    return "The user has not seen this preview yet. Show the summary, ask for a yes, and wait for their next message.";
  if (!isYes(lastUserText(history))) return "The user's last message is not a clear yes. Ask them to confirm the order.";
  return null;
}

/** acknowledge_high_value is only honoured after the user saw the ₹2,000 warning and then said yes. */
export function mayAcknowledgeHighValue(history: ModelMessage[]): boolean {
  return /needs_high_value_confirmation\\*":\s*true/.test(earlierResults(history)) && isYes(lastUserText(history));
}
