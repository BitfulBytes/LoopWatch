import { useEffect, useState } from "react";
import { api } from "./api.ts";
import { type Connection, followSession, type StoredEvent } from "./session-stream.ts";

export type SessionEvents =
  | { status: "loading" }
  | { status: "unknown" }
  | { status: "failed" }
  | { status: "ready"; events: StoredEvent[]; connection: Connection };

/** Loads what is stored of a session, then follows it live. Give the component a key per session. */
export function useSessionEvents(sessionId: string): SessionEvents {
  const [state, setState] = useState<SessionEvents>({ status: "loading" });

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;

    async function load() {
      const stored = await readStoredEvents(sessionId, signal);
      if (signal.aborted) return;
      if (stored === null) return setState({ status: "unknown" });

      setState({ status: "ready", events: mergeEvents([], stored), connection: "connecting" });
      const stop = followSession(sessionId, stored.at(-1)?.position ?? 0, {
        onMessage: (event) =>
          setState((now) =>
            now.status === "ready" ? { ...now, events: mergeEvents(now.events, [event]) } : now,
          ),
        onConnection: (connection) =>
          setState((now) => (now.status === "ready" ? { ...now, connection } : now)),
      });
      signal.addEventListener("abort", stop);
    }

    load().catch(() => {
      if (!signal.aborted) setState({ status: "failed" });
    });
    return () => controller.abort();
  }, [sessionId]);

  return state;
}

/** Null when the server does not know the session. */
async function readStoredEvents(sessionId: string, signal: AbortSignal) {
  const stored: StoredEvent[] = [];
  let hasMore = true;
  while (hasMore) {
    const response = await api.sessions[":sessionId"].events.$get(
      {
        param: { sessionId: encodeURIComponent(sessionId) },
        query: { after: String(stored.at(-1)?.position ?? 0) },
      },
      { init: { signal } },
    );
    if (response.status === 404) return null;
    if (response.status !== 200) throw new Error("Could not read the session");
    const page = await response.json();
    stored.push(...page.events);
    hasMore = page.hasMore;
  }
  return stored;
}

/** An event arrives again, under a new position, after its session was mapped again. The latest wins. */
export function mergeEvents(known: StoredEvent[], added: StoredEvent[]): StoredEvent[] {
  const byId = new Map(known.map((stored) => [stored.event.id, stored]));
  for (const stored of added) {
    const current = byId.get(stored.event.id);
    if (current && current.position >= stored.position) continue;
    // Deleted first, so the replacement takes its new place at the end.
    byId.delete(stored.event.id);
    byId.set(stored.event.id, stored);
  }
  return [...byId.values()];
}
