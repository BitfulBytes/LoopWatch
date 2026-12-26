import { groupByRepository } from "@loopwatch/shared/group-by-repository";
import { type ListedSession, toListed } from "@loopwatch/shared/listed-session";
import type { Appended, Batch, EventStore } from "./event-store.ts";
import { IDLE_AFTER_MS } from "./idle-after.ts";
import { SessionListeners } from "./session-listeners.ts";
import type { AppendSummary, SessionStore } from "./session-store.ts";

interface IdleSession {
  /** Differs once the session's events change. */
  version: string;
  listed: ListedSession;
}

/** Keeps sessions in the event store and tells live streams about new events. */
export class SqliteSessionStore implements SessionStore {
  readonly #events: EventStore;
  readonly #listeners = new SessionListeners();
  /**
   * Summaries of idle sessions by ID, so that listing does not read every stored event again. They
   * hold until the session's events change. An active session also changes with time.
   */
  #idle = new Map<string, IdleSession>();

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

  /** Tells live streams about events that were replaced in the event store itself. */
  notifyReplaced(sessionIds: string[]) {
    this.#listeners.notify(sessionIds);
  }

  append(events: unknown[]): AppendSummary {
    const { stored, duplicates, quarantined } = this.ingest({ lines: [], events });
    return { stored: stored.length, duplicates, quarantined };
  }

  listSessions() {
    const idle = new Map<string, IdleSession>();
    const listed = this.#events.sessions().flatMap(({ id, lastPosition, eventCount }) => {
      const version = `${lastPosition}/${eventCount}`;
      const known = this.#idle.get(id);
      const current = known?.version === version ? known.listed : this.listedSession(id);
      if (current?.summary.status === "idle") idle.set(id, { version, listed: current });
      return current ?? [];
    });
    this.#idle = idle;
    return groupByRepository(listed);
  }

  listedSession(sessionId: string) {
    const stored = this.readEvents(sessionId, 0, Number.MAX_SAFE_INTEGER);
    const events = stored.map(({ event }) => event);
    return toListed(sessionId, events, { idleAfterMs: IDLE_AFTER_MS });
  }

  hasSession(sessionId: string) {
    return this.#events.hasSession(sessionId);
  }

  readEvents(sessionId: string, after: number, limit: number) {
    return this.#events.eventsOf(sessionId, { after, limit });
  }

  subscribe(sessionId: string, onChange: () => void) {
    return this.#listeners.subscribe(sessionId, onChange);
  }

  subscribeAll(onChange: (sessionId: string) => void) {
    return this.#listeners.subscribeAll(onChange);
  }
}
