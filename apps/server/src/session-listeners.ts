/** Tells live streams that their session has new events. */
export class SessionListeners {
  readonly #listeners = new Map<string, Set<() => void>>();

  /** Calls `onChange` for the session until the returned function is called. */
  subscribe(sessionId: string, onChange: () => void) {
    const listeners = this.#listeners.get(sessionId) ?? new Set();
    this.#listeners.set(sessionId, listeners);
    listeners.add(onChange);
    return () => {
      listeners.delete(onChange);
      if (listeners.size === 0) this.#listeners.delete(sessionId);
    };
  }

  notify(sessionIds: Iterable<string>) {
    for (const sessionId of sessionIds) {
      for (const listener of this.#listeners.get(sessionId) ?? []) listener();
    }
  }
}
