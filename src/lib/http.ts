// Shared helpers for route handlers: who is calling, and how errors become JSON.
import { cookies } from "next/headers";
import { CommerceError, createToken, verifyToken } from "@/commerce";
import { getDb } from "@/db";

export const SESSION_COOKIE = "twiggy_session";
const SESSION_SECONDS = 60 * 60 * 24 * 14;

/** Logs a user in by setting an httpOnly cookie that holds an opaque token. */
export async function startSession(userId: string) {
  const token = await createToken(await getDb(), userId, "session", SESSION_SECONDS);
  (await cookies()).set(SESSION_COOKIE, token, {
    httpOnly: true, // page scripts can't read it
    sameSite: "lax", // other sites can't send it with a POST
    secure: Boolean(process.env.VERCEL),
    path: "/",
    maxAge: SESSION_SECONDS,
  });
}

/** The calling user, from an Authorization header or the session cookie. Null if neither is valid. */
export async function currentUserId(req?: Request): Promise<string | null> {
  const header = req?.headers.get("authorization") ?? "";
  const bearer = /^Bearer (.+)$/i.exec(header)?.[1];
  const raw = bearer ?? (await cookies()).get(SESSION_COOKIE)?.value;
  return (await verifyToken(await getDb(), raw))?.userId ?? null;
}

export async function requireUserId(req: Request): Promise<string> {
  const id = await currentUserId(req);
  if (!id) throw new CommerceError("UNAUTHENTICATED", "Log in or send a valid bearer token.", "See the README for how to get a token.", 401);
  return id;
}

export async function readJson(req: Request): Promise<Record<string, unknown>> {
  const body = await req.json().catch(() => null);
  if (!body || typeof body !== "object" || Array.isArray(body))
    throw new CommerceError("INVALID_JSON", "Send a JSON object.", "Check the request body.");
  return body as Record<string, unknown>;
}

/** Runs a handler and turns failures into { code, message, next_step }. */
export async function respond(fn: () => Promise<unknown>, status = 200): Promise<Response> {
  try {
    const result = await fn();
    return result instanceof Response ? result : Response.json(result, { status });
  } catch (e) {
    if (e instanceof CommerceError) return Response.json({ code: e.code, message: e.message, next_step: e.next_step }, { status: e.status });
    console.error(e);
    return Response.json({ code: "INTERNAL", message: "Something went wrong.", next_step: "Try again." }, { status: 500 });
  }
}

export const clientIp = (req: Request) => req.headers.get("x-forwarded-for")?.split(",")[0].trim() ?? "local";
