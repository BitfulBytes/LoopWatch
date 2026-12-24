import type { InferResponseType } from "hono/client";
import { api } from "./api.ts";

const { stream } = api.sessions[":sessionId"];

export type StoredEvent = InferResponseType<typeof stream.$get, 200>;

interface Handlers {
  onEvent: (stored: StoredEvent) => void;
  /** The browser gave up, so nothing more will arrive. It reconnects by itself after a lost connection. */
  onClosed: () => void;
}

/**
 * Follows a session from after the given position, until the returned function is called. This is the
 * only place that opens the live stream and parses its messages.
 */
export function followSession(sessionId: string, after: number, { onEvent, onClosed }: Handlers) {
  const source = new EventSource(
    stream.$path({
      param: { sessionId: encodeURIComponent(sessionId) },
      query: { after: String(after) },
    }),
  );
  source.onmessage = ({ data }) => onEvent(JSON.parse(data) as StoredEvent);
  source.onerror = () => {
    if (source.readyState === EventSource.CLOSED) onClosed();
  };
  return () => source.close();
}
