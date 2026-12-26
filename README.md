# Twiggy Genie

Order food by saying what you want, from Twiggy's own chat or from any AI assistant that speaks MCP. The model suggests; the server enforces diet, allergies, budget and confirmation.

- **Live app:** `https://twiggy-genie-red-two.vercel.app`
- **MCP endpoint:** `https://twiggy-genie-red-two.vercel.app/mcp` (Streamable HTTP, bearer token)
- **How it works:** [ARCHITECTURE.md](ARCHITECTURE.md)

## Try it

Demo logins (also one-click buttons on the home page). Password for both: `twiggy-demo-2026`

| Email | Profile |
|---|---|
| `asha@twiggy.demo` | Vegetarian, peanut allergy, Bengaluru, ₹300 |
| `kabir@twiggy.demo` | Non-veg, shellfish allergy, Mumbai, ₹600 |

### Get a test token for MCP

```bash
curl -X POST https://twiggy-genie-red-two.vercel.app/api/eval/token \
  -H "Content-Type: application/json" \
  -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'
# {"token":"tw_..."}
```

Each call creates a new user. For your own account, use **Create token** on the profile page.

### Connect a client

Cursor, or any client that accepts a URL and headers:

```json
{ "mcpServers": { "twiggy": { "url": "https://twiggy-genie-red-two.vercel.app/mcp", "headers": { "Authorization": "Bearer tw_..." } } } }
```

Claude Desktop, through `mcp-remote`:

```json
{ "mcpServers": { "twiggy": { "command": "npx", "args": ["-y", "mcp-remote", "https://twiggy-genie-red-two.vercel.app/mcp", "--header", "Authorization:${AUTH}"], "env": { "AUTH": "Bearer tw_..." } } } }
```

MCP Inspector:

```bash
npx @modelcontextprotocol/inspector --cli https://twiggy-genie-red-two.vercel.app/mcp --transport http \
  --method tools/list --header "Authorization: Bearer tw_..."
```

Tools: `search_restaurants`, `get_menu`, `add_to_cart`, `view_cart`, `preview_order`, `place_order`, `track_order`, `cancel_order`.

## Run locally

Needs Node 22+. No database to install: without `DATABASE_URL` it uses an in-process Postgres stored in `.pglite/`.

```bash
npm install
cp .env.example .env.local     # add GROQ_API_KEY and/or GOOGLE_GENERATIVE_AI_API_KEY
npm run dev                    # http://localhost:3000
npm test
```

## Deploy (Vercel + Neon)

1. Create a Neon project and copy its **pooled** connection string.
2. Import this repo in Vercel. Before deploying, set `DATABASE_URL`, `GROQ_API_KEY`, `GOOGLE_GENERATIVE_AI_API_KEY` and `ORDER_SPEED_MULTIPLIER` (see `.env.example`).
3. Deploy. The `vercel-build` script creates the tables and loads the dataset before each build.

Use the production URL. Genie calls its own `/mcp`, and Vercel's login wall on preview URLs blocks that.

## REST API

All under `/api/v1`, with the login cookie or a bearer token: `GET profile`, `PUT profile`, `GET restaurants`, `GET restaurants/:id/menu`, `GET search`, `GET|PUT|DELETE cart`, `POST previews`, `GET|POST orders`, `GET orders/:id`, `POST orders/:id/cancel`, `POST tokens`.

## Evals

```bash
npm run eval -- --url https://twiggy-genie-red-two.vercel.app
```

Runs 25 of the sample intents (all 13 distinct requests, all six cities). Each gets a fresh user on the live server and talks to the real agent. A scripted user answers questions and says yes to previews. Grading reads the dataset and the user's real cart and orders, not what the agent claims. API errors count as failures. A full run needs more tokens than Groq's free daily quota, so leave `GROQ_API_KEY` out of `.env.local` to run it on Gemini alone. Transcripts go to `evals/results.json`.

<!-- eval:start -->
Not run yet. The command above replaces this line with the results.
<!-- eval:end -->

## Known limits

- Clients must be able to send an `Authorization` header. There is no OAuth sign-in flow.
- With an outside assistant, the server can't see whether the user really said yes. It guarantees that a fresh preview of exactly this cart came first. Genie adds its own check of the user's message.
- ETA uses straight-line distance at 20 km/h. Without a saved location it measures from the city centre.
- Only `is_open` decides whether a restaurant takes orders; `open_hours` is shown for information.
- There are no delivery fees or taxes in the dataset, so totals are item prices.
- The LLM runs on free plans. Groq answers first and Gemini takes over when its quota runs out; a very busy day can exhaust both.
- Voice input depends on the browser (Chrome, Edge, Safari).
