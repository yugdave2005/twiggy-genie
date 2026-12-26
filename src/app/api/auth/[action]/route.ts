// POST /api/auth/signup | login | logout
import { cookies } from "next/headers";
import { CommerceError, logIn, rateLimit, revokeToken, signUp } from "@/commerce";
import { getDb } from "@/db";
import { SESSION_COOKIE, clientIp, readJson, respond, startSession } from "@/lib/http";

export const POST = (req: Request, { params }: { params: Promise<{ action: string }> }) =>
  respond(async () => {
    const { action } = await params;
    const db = await getDb();

    if (action === "logout") {
      const jar = await cookies();
      const raw = jar.get(SESSION_COOKIE)?.value;
      if (raw) await revokeToken(db, raw);
      jar.delete(SESSION_COOKIE);
      return { ok: true };
    }
    if (action !== "login" && action !== "signup") throw new CommerceError("NOT_FOUND", "Unknown action.", "Use signup, login or logout.", 404);

    const body = await readJson(req);
    const email = String(body.email ?? "");
    const password = String(body.password ?? "");
    await rateLimit(db, `auth:${clientIp(req)}`, 30, 900); // slows down password guessing
    const user = action === "signup" ? await signUp(db, { ...body, email, password }) : await logIn(db, email, password);
    await startSession(user.id);
    return { ok: true };
  });
