import { getOptionalUser } from "@/lib/session";
import { auctionPulse, auctionSnapshot } from "@/lib/auctions";

const POLL_MS = 1500;
const HEARTBEAT_MS = 15_000;
/** Connections are recycled so serverless runtimes never hit their max duration; EventSource reconnects by itself. */
const MAX_STREAM_MS = 4 * 60_000;

/** Server-Sent Events: pushes a fresh snapshot whenever the auction's version or status changes. */
export async function GET(request: Request, ctx: RouteContext<"/api/auctions/[id]/stream">) {
  const { id } = await ctx.params;
  const user = await getOptionalUser();
  const viewerId = user?.id ?? null;
  const first = await auctionSnapshot(id, viewerId);
  if (!first) return new Response("Subasta no encontrada.", { status: 404 });

  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      let closed = false;
      const startedAt = Date.now();
      let lastVersion = first.version;
      let lastStatus = first.status;
      let lastBeat = Date.now();
      const send = (chunk: string) => {
        if (!closed) controller.enqueue(encoder.encode(chunk));
      };
      const close = () => {
        if (closed) return;
        closed = true;
        try {
          controller.close();
        } catch {
          return;
        }
      };
      request.signal.addEventListener("abort", close);
      send(`retry: 3000\nevent: snapshot\ndata: ${JSON.stringify(first)}\n\n`);

      while (!closed && Date.now() - startedAt < MAX_STREAM_MS) {
        await new Promise((r) => setTimeout(r, POLL_MS));
        if (closed) break;
        try {
          const pulse = await auctionPulse(id);
          if (!pulse) break;
          const now = Date.now();
          const open = pulse.status === "LIVE" || pulse.status === "SCHEDULED";
          const due = open && (pulse.endsAt.getTime() <= now || (pulse.status === "SCHEDULED" && pulse.startsAt.getTime() <= now));
          if (pulse.version !== lastVersion || pulse.status !== lastStatus || due) {
            const snapshot = await auctionSnapshot(id, viewerId);
            if (!snapshot) break;
            lastVersion = snapshot.version;
            lastStatus = snapshot.status;
            send(`event: snapshot\ndata: ${JSON.stringify(snapshot)}\n\n`);
            lastBeat = now;
          } else if (now - lastBeat >= HEARTBEAT_MS) {
            send(`event: ping\ndata: ${JSON.stringify({ serverNow: new Date().toISOString() })}\n\n`);
            lastBeat = now;
          }
        } catch (error) {
          console.error("[auction-stream]", error);
          send(`event: error\ndata: ${JSON.stringify({ message: "Reconectando…" })}\n\n`);
          break;
        }
      }
      close();
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}
