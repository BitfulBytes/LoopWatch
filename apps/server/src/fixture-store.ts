import { fixtures } from "@loopwatch/fixtures";
import { endingNow } from "./ending-now.ts";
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
