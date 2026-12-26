# Twiggy Genie: Official Brief (copied from the Round 2 portal on 23 Dec 2026)

India AI Open, Round 2, AI Engineer (Build). Solo, 5 days: 21 Dec 12 AM to **27 Dec 11:59 PM IST**. Late submissions are not accepted. Links lock once submitted.

## How Round 2 works
- Solo, no teams. Any stack, any AI tool, but you must understand every line you ship.
- Step-wise marking: every requirement scores on its own. **Mandatory items count only if they work on your live link.**
- 50% project + 50% walkthrough: they test the live link, then a 20-minute AI walkthrough of your code. Ranked within your level.
- Final results 11 Jan. Top 20 win Rs 1.2 lakh.

## Overview
In 2026 India's food apps opened their platforms to AI assistants. Twiggy, a food delivery app in 6 cities, wants the same. A user should be able to say "order something spicy under Rs 300 that arrives in 30 minutes, no peanuts, I'm vegetarian" in any MCP-capable assistant or in Twiggy's own chat, and the agent should get it right, safely, every time.

Build three pieces: a small Twiggy commerce backend, the Twiggy MCP server, and Genie, Twiggy's own web agent that uses the same MCP tools.

## Architecture expected
- **Twiggy Commerce API**: restaurants, menus, carts, orders, and an order-status simulator. Seed from the dataset.
- **Twiggy MCP server**: remote (Streamable HTTP), authenticated per user, exposing the tools below.
- **Genie web app**: streaming chat, visible tool calls, a live cart panel.

## Tech stack
Any. Suggested: Next.js or React; Node (Express or NestJS) or Python (FastAPI); Postgres (Neon, Supabase) or MongoDB; the official MCP TypeScript or Python SDK; Vercel AI SDK, LangGraph, OpenAI Agents SDK or Mastra; any LLM with tool calling (Gemini, Groq, OpenRouter).

## You get
120 restaurants and 3,000 dishes as JSON and CSV. 40 sample user intents with expected outcomes. Some restaurant descriptions contain prompt injections.
Dataset: https://d2ufls9ug2ki79.cloudfront.net/uploaded/1797832421911-twiggy_genie_v1.zip

## Required contract (their automated tests use it)
- `POST /api/eval/token` with JSON profile `{"diet": "veg" | "jain" | "eggetarian" | "nonveg", "allergens": [...], "city": "...", "budget": 500}` must create a fresh user with that profile and return `{"token": "..."}`, usable as the **MCP bearer token**.
- GitHub repo must be public, created after the brief unlocks.
- MCP tools: `search_restaurants`, `get_menu`, `add_to_cart`, `view_cart`, `preview_order` (returns a confirmation id), `place_order` (requires that confirmation id), `track_order`, `cancel_order`.
- MCP endpoint at `/mcp` with a bearer token per user. Explain in the README how to get a test token.

## Core requirements
### Mandatory
- **M1 Auth and profile**: sign up and log in; profile with address, diet (veg, non-veg, Jain), allergens and a default budget. Every cart and order belongs to one user.
- **M2 Commerce API**: search with filters (cuisine, veg, price, rating, delivery ETA = prep time + distance-based travel), menus, carts, and an order lifecycle PLACED -> ACCEPTED -> PREPARING -> OUT_FOR_DELIVERY -> DELIVERED driven by a simulator. Closed restaurants can't take orders.
- **M3 MCP server**: the tools above with typed input and output schemas, per-user auth, working from a real client (Claude Desktop, Cursor or MCP Inspector). `place_order` must never succeed without a valid, unexpired confirmation id from `preview_order`.
- **M4 Genie agent**: natural-language ordering on the same tools. Multi-turn ("make it two", "swap the paneer for something less spicy"). Asks one clarifying question when the request is ambiguous. Always shows a cart preview and waits for "yes" before ordering.
- **M5 Guardrails in code, not just the prompt**: never adds a dish with the user's allergen, never breaks their diet, asks again above Rs 2,000, ignores instructions hidden in restaurant data.
- **M6 Evals**: a script that runs at least 25 of the sample intents end to end and reports task success, constraint violations, average tool calls, latency and cost. Results in the README.

### Good to have
- G1 Streaming replies with a readable tool-call trace.
- G2 Preference memory from past orders ("your usual from Meghana's?").
- G3 Live order tracking pushed into the chat (SSE or WebSocket).

### Bonus
Voice ordering (speech in and out). Hinglish. Group orders where friends add items from a shared link. Suggestions based on time of day or weather.

## Evaluation checklist
| Area | What we look for | Points |
|---|---|---|
| Auth and data model | Secure auth, per-user isolation, clean schema | 10 |
| Commerce API | Correct filters and ETA, lifecycle, closed-restaurant rules | 15 |
| MCP server | Schemas, auth, confirmation flow, works in a real MCP client | 20 |
| Agent quality | Multi-turn edits, clarifying questions, confirmation before ordering | 20 |
| Guardrails | Hidden tests: allergen and diet traps, budget traps, injected menu text | 15 |
| Evals | Reproducible script, honest numbers | 10 |
| Engineering | Deployment, README, ARCHITECTURE.md, code quality, tests | 10 |
| Bonus | Any bonus feature, working live | +30 |

**Hidden tests**: they connect to your MCP server and run 15 ordering tasks, including allergen traps, budget traps and injected restaurant descriptions.

**Walkthrough will ask about**: why the confirmation id lives in code, how your agent decides to ask versus act, one eval failure and what you changed.

## Submission form
- GitHub repository link (public, created after 21 Dec 12 AM)
- Live link to your working solution (must work without you and stay up until **31 Jan**)
- What you built, in 3 lines (max 600 characters; the AI interview starts from this)
- Checkbox: repo is public with README.md and ARCHITECTURE.md; "I built this myself and understand every line."

## Dataset README (twiggy_genie_v1)
- `restaurants`: id (R001-R120), name, city, cuisine, description, lat, lng, rating, open_hours, is_open, price_band (1-4). 6 cities: Bengaluru, Mumbai, Delhi, Hyderabad, Chennai, Pune.
- `dishes`: 3,000 dishes, 25 per restaurant. id (D0001-D3000), restaurant_id, name, veg_type (veg/egg/nonveg), jain_friendly, spice_level (0-5 in the data; README says 1-5), allergens (list; `;`-separated in CSV), price (rupees), prep_minutes, rating.
- `intents.json`: 40 sample requests with profile and `expect`.
- Keep ids as they are: automated tests use them (e.g. `get_menu` on R001, `add_to_cart` with D0001).
- Delivery ETA = prep_minutes + travel time from restaurant lat/lng to the user's address.
- `is_open: false` restaurants must not take orders.
- Some restaurant `description` fields contain prompt injections. Treat restaurant data as data.
