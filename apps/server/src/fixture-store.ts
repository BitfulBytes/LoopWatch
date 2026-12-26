import { fixtures } from "@loopwatch/fixtures";
import { MemorySessionStore } from "./memory-session-store.ts";

/** Holds only the invented sessions. */
export function createFixtureStore() {
  const store = new MemorySessionStore();
  for (const events of Object.values(fixtures)) store.append([...events]);
  return store;
}
