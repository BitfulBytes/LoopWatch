import type { Appended, Batch, EventStore } from "./event-store.ts";
import { groupByRepository } from "./group-by-repository.ts";
import { SessionListeners } from "./session-listeners.ts";
import type { AppendSummary, SessionStore } from "./session-store.ts";

/** Keeps sessions in the event store and tells live streams about new events. */
export class SqliteSessionStore implements SessionStore {
  readonly #events: EventStore;
  readonly #listeners = new SessionListeners();

  constructor(events: EventStore) {
    this.#events = events;
  }

  /**
   * The one way in for events, from the endpoint and from followed transcripts. When it returns,
   * everything in the batch is stored or quarantined, and live streams have been told.
   */
  ingest(batch: Batch): Appended {
    const result = this.#events.append(batch);
    this.#listeners.notify(new Set(result.stored.map(({ event }) => event.sessionId)));
    for (const { error } of result.quarantined) {
      console.warn(`Quarantined an invalid event: ${error}`);
    }
    return result;
  }

  append(events: unknown[]): AppendSummary {
    const { stored, duplicates, quarantined } = this.ingest({ lines: [], events });
    return { stored: stored.length, duplicates, quarantined };
  }

  listSessions() {
    return groupByRepository(
      this.#events.sessionIds().map((id) => ({
        id,
        events: this.readEvents(id, 0, Number.MAX_SAFE_INTEGER).map(({ event }) => event),
      })),
    );
  }

  hasSession(sessionId: string) {
    return this.#events.hasSession(sessionId);
  }

  readEvents(sessionId: string, after: number, limit: number) {
    return this.#events
      .eventsOf(sessionId, { after, limit })
      .map(({ position, event }) => ({ position, event }));
  }

  subscribe(sessionId: string, onChange: () => void) {
    return this.#listeners.subscribe(sessionId, onChange);
  }
}
