import type { InferResponseType } from "hono/client";
import { api } from "./api.ts";

const { stream } = api.sessions[":sessionId"];
const { stream: listStream } = api.sessions;

export type StoredEvent = InferResponseType<typeof stream.$get, 200>;
export type SessionListMessage = InferResponseType<typeof listStream.$get, 200>;

/**
 * The browser reconnects by itself after a lost connection, and gets what it missed. It gives up when
 * the server refuses the stream, and then nothing more arrives.
 */
export type Connection = "connecting" | "connected" | "reconnecting" | "disconnected";

interface Handlers<Message> {
  onMessage: (message: Message) => void;
  onConnection: (connection: Connection) => void;
}

/** Follows a session from after the given position, until the returned function is called. */
export function followSession(sessionId: string, after: number, handlers: Handlers<StoredEvent>) {
  const path = stream.$path({
    param: { sessionId: encodeURIComponent(sessionId) },
    query: { after: String(after) },
  });
  return follow(path, handlers);
}

/**
 * Follows the session list until the returned function is called. Each connection starts with the whole
 * list, so nothing is missed after a reconnect.
 */
export function followSessionList(handlers: Handlers<SessionListMessage>) {
  return follow(listStream.$path(), handlers);
}

/** The only place that opens a live stream and parses its messages. */
function follow<Message>(path: string, { onMessage, onConnection }: Handlers<Message>) {
  const source = new EventSource(path);
  source.onmessage = ({ data }) => onMessage(JSON.parse(data) as Message);
  source.onopen = () => onConnection("connected");
  source.onerror = () =>
    onConnection(source.readyState === EventSource.CLOSED ? "disconnected" : "reconnecting");
  return () => source.close();
}
