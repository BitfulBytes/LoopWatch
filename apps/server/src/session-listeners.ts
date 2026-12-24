/** Tells live streams that their session has new events. */
export class SessionListeners {
  readonly #listeners = new Map<string, Set<() => void>>();
  readonly #ofAll = new Set<(sessionId: string) => void>();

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

  /** Calls `onChange` for every session until the returned function is called. */
  subscribeAll(onChange: (sessionId: string) => void) {
    this.#ofAll.add(onChange);
    return () => {
      this.#ofAll.delete(onChange);
    };
  }

  notify(sessionIds: Iterable<string>) {
    for (const sessionId of sessionIds) {
      for (const listener of this.#listeners.get(sessionId) ?? []) listener();
      for (const listener of this.#ofAll) listener(sessionId);
    }
  }
}
