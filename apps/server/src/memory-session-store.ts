import { type AgentEvent, agentEventSchema } from "@loopwatch/shared";
import { groupByRepository } from "@loopwatch/shared/group-by-repository";
import { toListed } from "@loopwatch/shared/listed-session";
import { z } from "zod";
import type { QuarantinedEvent, StoredEvent } from "./event-store.ts";
import { IDLE_AFTER_MS } from "./idle-after.ts";
import { SessionListeners } from "./session-listeners.ts";
import type { SessionStore } from "./session-store.ts";

/** Holds everything in memory, for tests and invented sessions. Invalid events are not kept. */
export class MemorySessionStore implements SessionStore {
  #lastPosition = 0;
  readonly #eventIds = new Set<string>();
  readonly #sessions = new Map<string, StoredEvent[]>();
  readonly #listeners = new SessionListeners();

  append(events: unknown[]) {
    const changed = new Set<string>();
    const quarantined: QuarantinedEvent[] = [];
    let stored = 0;
    for (const [index, candidate] of events.entries()) {
      const { success, data: event, error } = agentEventSchema.safeParse(candidate);
      if (!success) {
        quarantined.push({ index, error: z.prettifyError(error) });
        continue;
      }
      if (this.#eventIds.has(event.id)) continue;
      this.#insert(event);
      changed.add(event.sessionId);
      stored += 1;
    }
    this.#listeners.notify(changed);
    return { stored, duplicates: events.length - stored - quarantined.length, quarantined };
  }

  listSessions() {
    return groupByRepository(
      [...this.#sessions.keys()].flatMap((id) => this.listedSession(id) ?? []),
    );
  }

  listedSession(sessionId: string) {
    const events = (this.#sessions.get(sessionId) ?? []).map(({ event }) => event);
    return toListed(sessionId, events, { idleAfterMs: IDLE_AFTER_MS });
  }

  hasSession(sessionId: string) {
    return this.#sessions.has(sessionId);
  }

  readEvents(sessionId: string, after: number, limit: number) {
    const events = this.#sessions.get(sessionId) ?? [];
    const start = events.findIndex(({ position }) => position > after);
    return start === -1 ? [] : events.slice(start, start + limit);
  }

  subscribe(sessionId: string, onChange: () => void) {
    return this.#listeners.subscribe(sessionId, onChange);
  }

  subscribeAll(onChange: (sessionId: string) => void) {
    return this.#listeners.subscribeAll(onChange);
  }

  #insert(event: AgentEvent) {
    this.#lastPosition += 1;
    this.#eventIds.add(event.id);
    const events = this.#sessions.get(event.sessionId) ?? [];
    events.push({ position: this.#lastPosition, event });
    this.#sessions.set(event.sessionId, events);
  }
}
