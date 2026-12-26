# Architecture

**One rule: the model proposes, the server enforces.** Outside assistants use our tools with prompts we don't control, so no safety rule may live only in a prompt.

```mermaid
flowchart LR
  A[Claude Desktop, Cursor, ...] -- bearer token --> M["/mcp (8 tools)"]
  B[Browser] -- cookie --> C["/api/chat (Genie agent)"]
  C -- 5-minute token --> M
  C <--> L[LLM]
  B -- cookie --> R["/api/v1 (REST)"]
  M --> K[src/commerce: all rules]
  R --> K
  K --> D[(Postgres)]
```

One Next.js app. `src/mcp` and `src/app/api` are thin wrappers; every business rule is in `src/commerce`. Genie is a real MCP client: it orders only through `/mcp`, like any other assistant. The chat route reads the profile and past orders directly, to write the prompt.

| Folder | Job |
|---|---|
| `src/commerce` | Search, cart, preview, orders, users, safety rules, rate limits |
| `src/mcp` | Tool names, descriptions, input and output schemas |
| `src/agent` | Prompt, agent loop, confirmation gate |
| `src/app` | Routes and pages |
| `src/db` | Schema, seed, connection |
| `evals`, `tests` | End-to-end evals with an LLM; 54 tests without one |

## Auth

- Passwords: scrypt with a random salt.
- Tokens: 24 random bytes, stored only as a SHA-256 hash, with an expiry. Kinds: `session` (httpOnly cookie, refused by `/mcp`), `mcp`, and `genie` (one chat turn).
- The user id always comes from the token. No tool has a user id argument. Someone else's order or confirmation id gives the same error as one that doesn't exist.
- `/api/eval/token` is public because the brief requires it. It can only create new users.

Opaque tokens instead of OAuth: the brief asks for a bearer token per user, and a database lookup makes tokens easy to revoke. OAuth would add one-click connection from more clients.

## How an order happens

1. `add_to_cart` locks the user's cart row, checks every rule, and raises the cart `version`.
2. `preview_order` checks again and stores a **confirmation id** bound to the user, cart version, items and total. It lasts 10 minutes.
3. `place_order` takes only that id. It checks owner, expiry and cart version, then runs every rule again on live data. The preview row is locked and remembers its order, so a retry or double-click returns the same order.

**Why the id lives in code:** a prompt can be ignored, forgotten or overridden by injected text. An id the model can't invent makes "order without a preview" impossible, not just discouraged.

**Above ₹2,000:** the first preview's id can't place the order. A second preview with `acknowledge_high_value` is needed, and the flag is ignored unless this exact cart was previewed before.

**Genie's extra gate** (`src/agent/gate.ts`): `place_order` runs only if the user's latest message is a clear yes (English, Hinglish or Hindi) and the id was shown in an earlier turn.

**Where it is weak:** an outside assistant could call preview and place in a row without asking its user. The server can't see that conversation. We state the rule in the tool descriptions and mark `place_order` as destructive so clients can prompt.

## Safety rules

| Rule | Where |
|---|---|
| Diet and allergens are hard filters, from data fields and never from dish names | `dishViolation` in `safety.ts` |
| Missing allergen data counts as unsafe; unknown words like "sesame" are reported | `safety.ts` |
| A request can tighten saved restrictions, never loosen them | `withExtra` |
| Checked at search, add, preview and place | `search.ts`, `cart.ts`, `orders.ts` |
| Injected restaurant text never leaves the database; no tool accepts an address | `search.ts`, `resolveAddress` |
| Limits on quantity, order value and request rate | `vocab.ts`, `ratelimit.ts` |

## Ask or act

Genie acts when a request implies a dish, cuisine, taste, diet, allergy or price, and states its assumptions. It asks one question when nothing narrows the choice, or when "make it two" has no cart to refer to. This one is in the prompt on purpose: a wrong guess costs a message, not safety.

## Order status

Computed from `placed_at` and the clock on each read, so there is no worker or cron to fail. `ORDER_SPEED_MULTIPLIER` speeds it up for demos. The browser gets changes over Server-Sent Events. Cancelling works until the kitchen starts.

## LLM

`src/agent/model.ts` tries Groq first and hands the same call to Gemini if Groq fails, usually on its free token quota. A provider can also fail after it starts streaming, so output is held until the first word or tool call; until then the switch is invisible. Safety doesn't depend on which model answers, because the rules are in `src/commerce`. A full order turn is about 12,000 tokens over four calls.

## Budget

A budget stated for this order is passed as `max_total` and blocks the preview. The saved default budget caps dish prices in search and only warns on totals, since ordering for two is normal.

## The 3D dishes

`src/components/stage` draws six dishes with three.js. They are modelled in code, so there are no image or model files. three.js is loaded only when a stage is on screen (about 150 KB compressed) and drawing stops when it is hidden. People who ask for reduced motion get still pictures, and without WebGL the words and buttons still work. After login, only dishes that fit the person's city, diet and allergies are shown; the server still checks every order.

## Dataset decisions

Full list in [docs/DATA_NOTES.md](docs/DATA_NOTES.md). The main ones: 8 injected descriptions are stored unchanged but never served; 9 closed restaurants can't take orders; repeated dish names keep their own ids; empty results explain why.

## At 100 times the traffic

Search loads one city's dishes per call, which is fine for 500 rows and not for 50,000: move the filters into SQL with indexes. SSE polls the database per viewer: use a pub/sub channel. The LLM quota runs out first of all: paid tier, caching and a smaller model for simple turns.
