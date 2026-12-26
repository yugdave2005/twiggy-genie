// GET /api/orders/stream?id=ord_... : pushes the order to the browser each time its status changes (Server-Sent Events).
// The function ends after 50 seconds; the browser's EventSource reconnects by itself.
import { trackOrder } from "@/commerce";
import { getDb } from "@/db";
import { requireUserId, respond } from "@/lib/http";

export const maxDuration = 60;

export const GET = (req: Request) =>
  respond(async () => {
    const userId = await requireUserId(req);
    const id = new URL(req.url).searchParams.get("id") ?? "";
    const db = await getDb();
    await trackOrder(db, userId, id); // 404 now if it isn't this user's order

    const encoder = new TextEncoder();
    const stream = new ReadableStream({
      async start(controller) {
        const end = Date.now() + 50_000;
        let last = "";
        try {
          while (Date.now() < end && !req.signal.aborted) {
            const order = await trackOrder(db, userId, id);
            if (order.status !== last) {
              last = order.status;
              controller.enqueue(encoder.encode(`data: ${JSON.stringify(order)}\n\n`));
            }
            if (last === "DELIVERED" || last === "CANCELLED") break;
            await new Promise((r) => setTimeout(r, 3000));
          }
          controller.close();
        } catch {
          // The browser went away; nothing to clean up.
        }
      },
    });
    return new Response(stream, { headers: { "Content-Type": "text/event-stream", "Cache-Control": "no-cache, no-transform" } });
  });
