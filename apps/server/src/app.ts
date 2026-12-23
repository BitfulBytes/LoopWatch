import { zValidator } from "@hono/zod-validator";
import { agentEventSchema } from "@loopwatch/shared";
import { type Context, Hono } from "hono";
import { z } from "zod";
import type { EventStore, StoredEvent } from "./event-store.ts";
import { MemoryEventStore } from "./memory-event-store.ts";
import { streamMessages } from "./stream-messages.ts";

const PAGE_SIZE = 500;

/** The position of the last event the client has. Omit it to start from the first event. */
const cursor = z.string().regex(/^\d+$/).transform(Number).pipe(z.int());
const fromCursor = z.object({ after: cursor.optional() });

const newEvents = z.object({ events: z.array(agentEventSchema) });

type SessionMessage =
  | ({ type: "event" } & StoredEvent)
  /** The client's events are stale. It should close the stream and load the session again. */
  | { type: "rebuilt" };

/** Gives every error response the same shape. */
function rejectInvalid(
  result: { success: true } | { success: false; error: z.core.$ZodError },
  c: Context,
) {
  if (!result.success) return c.json({ error: z.prettifyError(result.error) }, 400);
}

/** Keep the routes chained: the web app infers its types from the value this returns. */
export function createApp(store: EventStore = new MemoryEventStore()) {
  return new Hono()
    .get("/api/health", (c) => c.json({ status: "ok" as const }))
    .post("/api/events", zValidator("json", newEvents, rejectInvalid), (c) =>
      c.json(store.append(c.req.valid("json").events), 200),
    )
    .get("/api/sessions", (c) => c.json({ repositories: store.listSessions() }))
    .get("/api/sessions/:sessionId/events", zValidator("query", fromCursor, rejectInvalid), (c) => {
      const sessionId = c.req.param("sessionId");
      if (!store.hasSession(sessionId)) return c.json({ error: "Unknown session" }, 404);

      const { after = 0 } = c.req.valid("query");
      const events = store.readEvents(sessionId, after, PAGE_SIZE + 1);
      return c.json(
        { events: events.slice(0, PAGE_SIZE), hasMore: events.length > PAGE_SIZE },
        200,
      );
    })
    .get("/api/sessions/:sessionId/stream", zValidator("query", fromCursor, rejectInvalid), (c) => {
      const sessionId = c.req.param("sessionId");
      if (!store.hasSession(sessionId)) return c.json({ error: "Unknown session" }, 404);

      // Set by the browser when it reconnects, and then newer than the cursor in the URL.
      const lastEventId = cursor.safeParse(c.req.header("Last-Event-ID")).data;
      const after = lastEventId ?? c.req.valid("query").after ?? 0;
      return streamMessages<SessionMessage>(c, (send, signal) =>
        followSession(store, sessionId, after, send, signal),
      );
    });
}

export type Api = ReturnType<typeof createApp>;

/** Always reads from the store, never from the notification, so nothing is skipped or sent twice. */
async function followSession(
  store: EventStore,
  sessionId: string,
  after: number,
  send: (message: SessionMessage, id?: number) => Promise<void>,
  signal: AbortSignal,
) {
  let position = after;
  let rebuilt = false;
  let wake = () => {};
  const unsubscribe = store.subscribe(sessionId, (change) => {
    if (change === "rebuilt") rebuilt = true;
    wake();
  });
  signal.addEventListener("abort", () => wake());

  try {
    while (!signal.aborted) {
      if (rebuilt) {
        await send({ type: "rebuilt" });
        return;
      }
      const changed = new Promise<void>((resolve) => {
        wake = resolve;
      });
      const events = store.readEvents(sessionId, position, PAGE_SIZE);
      if (events.length === 0) await changed;
      for (const stored of events) {
        await send({ type: "event", ...stored }, stored.position);
        position = stored.position;
      }
    }
  } finally {
    unsubscribe();
  }
}
