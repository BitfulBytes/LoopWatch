import type { InferResponseType } from "hono/client";
import { api } from "./api.ts";

const { stream } = api.sessions[":sessionId"];

export type StoredEvent = InferResponseType<typeof stream.$get, 200>;

/**
 * The browser reconnects by itself after a lost connection, and gets what it missed. It gives up when
 * the server refuses the stream, and then nothing more arrives.
 */
export type Connection = "connecting" | "connected" | "reconnecting" | "disconnected";

interface Handlers {
  onEvent: (stored: StoredEvent) => void;
  onConnection: (connection: Connection) => void;
}

/**
 * Follows a session from after the given position, until the returned function is called. This is the
 * only place that opens the live stream and parses its messages.
 */
export function followSession(
  sessionId: string,
  after: number,
  { onEvent, onConnection }: Handlers,
) {
  const source = new EventSource(
    stream.$path({
      param: { sessionId: encodeURIComponent(sessionId) },
      query: { after: String(after) },
    }),
  );
  source.onmessage = ({ data }) => onEvent(JSON.parse(data) as StoredEvent);
  source.onopen = () => onConnection("connected");
  source.onerror = () =>
    onConnection(source.readyState === EventSource.CLOSED ? "disconnected" : "reconnecting");
  return () => source.close();
}
