import type { AgentEvent } from "@loopwatch/shared";
import type { EventStore, SessionChange, StoredEvent } from "./event-store.ts";
import {
  type RepositorySessions,
  type SessionSummary,
  summarizeSession,
} from "./session-summary.ts";

type Listener = (change: SessionChange) => void;

/** Holds everything in memory until the SQLite store replaces it. Nothing survives a restart. */
export class MemoryEventStore implements EventStore {
  #lastPosition = 0;
  readonly #eventIds = new Set<string>();
  readonly #sessions = new Map<string, StoredEvent[]>();
  readonly #listeners = new Map<string, Set<Listener>>();

  append(events: AgentEvent[]) {
    const changed = new Set<string>();
    let stored = 0;
    for (const event of events) {
      if (this.#eventIds.has(event.id)) continue;
      this.#insert(event);
      changed.add(event.sessionId);
      stored += 1;
    }
    for (const sessionId of changed) this.#notify(sessionId, "appended");
    return { stored, duplicates: events.length - stored };
  }

  /** Replaces a session's events, as after a mapper fix. They all get new positions. */
  rebuildSession(sessionId: string, events: AgentEvent[]) {
    for (const { event } of this.#sessions.get(sessionId) ?? []) this.#eventIds.delete(event.id);
    this.#sessions.delete(sessionId);
    for (const event of events) this.#insert(event);
    this.#notify(sessionId, "rebuilt");
  }

  listSessions(): RepositorySessions[] {
    const byRepository = new Map<string, SessionSummary[]>();
    for (const [id, stored] of this.#sessions) {
      const events = stored.map(({ event }) => event);
      const path = events[0]?.repository.path;
      if (path === undefined) continue;
      const sessions = byRepository.get(path) ?? [];
      sessions.push(summarizeSession(id, events));
      byRepository.set(path, sessions);
    }
    return [...byRepository]
      .map(([path, sessions]) => ({ path, sessions: sessions.sort(newestFirst) }))
      .sort((a, b) => newestFirst(a.sessions[0], b.sessions[0]));
  }

  hasSession(sessionId: string) {
    return this.#sessions.has(sessionId);
  }

  readEvents(sessionId: string, after: number, limit: number) {
    const events = this.#sessions.get(sessionId) ?? [];
    const start = events.findIndex(({ position }) => position > after);
    return start === -1 ? [] : events.slice(start, start + limit);
  }

  subscribe(sessionId: string, onChange: Listener) {
    const listeners = this.#listeners.get(sessionId) ?? new Set();
    this.#listeners.set(sessionId, listeners);
    listeners.add(onChange);
    return () => {
      listeners.delete(onChange);
      if (listeners.size === 0) this.#listeners.delete(sessionId);
    };
  }

  #insert(event: AgentEvent) {
    this.#lastPosition += 1;
    this.#eventIds.add(event.id);
    const events = this.#sessions.get(event.sessionId) ?? [];
    events.push({ position: this.#lastPosition, event });
    this.#sessions.set(event.sessionId, events);
  }

  #notify(sessionId: string, change: SessionChange) {
    for (const listener of this.#listeners.get(sessionId) ?? []) listener(change);
  }
}

/** Sessions without a known start go last. */
function newestFirst(a: SessionSummary | undefined, b: SessionSummary | undefined) {
  return (b?.startedAt ?? "").localeCompare(a?.startedAt ?? "");
}
