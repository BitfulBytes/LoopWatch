import { fixtures } from "@loopwatch/fixtures";
import type { AgentEvent } from "@loopwatch/shared";
import { MemorySessionStore } from "./memory-session-store.ts";

/**
 * Holds only the invented sessions, so the web app has something to show without any real ones. One of
 * them is running, until it was quiet for long enough to be idle.
 */
export function createFixtureStore() {
  const store = new MemorySessionStore();
  for (const [name, events] of Object.entries(fixtures)) {
    store.append(name === "running-session" ? endingNow(events) : [...events]);
  }
  return store;
}

/** Moves a session in time, so that its last event was received just now. */
function endingNow(events: readonly AgentEvent[]): AgentEvent[] {
  const shift = Date.now() - Date.parse(events.at(-1)?.receivedAt ?? "");
  const move = (time: string) => new Date(Date.parse(time) + shift).toISOString();
  return events.map((event) => ({
    ...event,
    occurredAt: event.occurredAt && move(event.occurredAt),
    receivedAt: move(event.receivedAt),
  }));
}
