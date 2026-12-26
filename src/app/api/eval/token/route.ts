// POST /api/eval/token  {diet, allergens, city, budget} -> { token }
// Required by the brief: creates a FRESH user with that profile. It can never return a token for an existing user.
import { createEvalUser, rateLimit } from "@/commerce";
import { getDb } from "@/db";
import { clientIp, readJson, respond } from "@/lib/http";

export const POST = (req: Request) =>
  respond(async () => {
    const db = await getDb();
    await rateLimit(db, `eval:${clientIp(req)}`, 500, 3600);
    const { token } = await createEvalUser(db, await readJson(req));
    return { token };
  });
