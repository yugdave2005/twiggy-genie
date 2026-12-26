# Requirement checklist

Marks are per area in the brief. "Tested" means tested locally. **Mandatory items only count on the live link, so tick the last column yourself after deploying.**

| ID | Requirement | Area (marks) | Where | Tested | Live |
|---|---|---|---|---|---|
| M1 | Sign up, log in, profile, per-user carts and orders | Auth (10) | `src/commerce/users.ts`, `src/lib/http.ts` | yes | [ ] |
| M2 | Search filters, ETA, menus, carts, lifecycle, closed restaurants | Commerce (15) | `src/commerce/` | yes | [ ] |
| M3 | `/mcp`, 8 tools, typed schemas, bearer auth, confirmation id | MCP (20) | `src/mcp/`, `src/app/mcp/route.ts` | yes: Inspector, v1 SDK client, AI SDK client | [ ] |
| M4 | Multi-turn edits, one clarifying question, preview then yes | Agent (20) | `src/agent/` | code gate yes; real LLM **no** | [ ] |
| M5 | Allergens, diet, ask again above ₹2,000, injections | Guardrails (15) | `safety.ts`, `orders.ts`, `gate.ts` | yes | [ ] |
| M6 | Eval script, 25+ intents, results in README | Evals (10) | `evals/run.ts` | runner yes; real run **not done** | [ ] |
| C1 | `POST /api/eval/token` | gates hidden tests | `src/app/api/eval/token` | yes | [ ] |
| E1 | Deployment, README, ARCHITECTURE, tests | Engineering (10) | | docs and tests | [ ] |
| G1 | Streaming with tool trace | optional | `tool-card.tsx` | yes | [ ] |
| G2 | "My usual" from past orders | optional | `usualDishes` in `orders.ts` | data yes; real LLM no | [ ] |
| G3 | Live tracking pushed into chat (SSE) | optional | `api/orders/stream` | yes | [ ] |
| B | Voice, Hinglish, time-of-day ideas | bonus (+30) | `use-voice.ts`, `prompt.ts`, `genie.tsx` | needs a real browser and LLM | [ ] |

Before submitting: public repo, live link opened in a private window, eval table in README filled in, live until 31 Jan.
