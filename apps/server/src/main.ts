import { createApp } from "./app.ts";
import { dataFolder } from "./data-folder.ts";
import { openEventStore } from "./event-store.ts";
import { createFixtureStore } from "./fixture-store.ts";
import { MemorySessionStore } from "./memory-session-store.ts";
import { serve } from "./serve.ts";
import { SqliteSessionStore } from "./sqlite-session-store.ts";

// With mock data the database stays closed, so invented and real sessions never mix.
// "1" starts with every invented session, "empty" with none, so that they can be replayed.
const fixtures = process.env.LOOPWATCH_FIXTURES;
const mockData = fixtures === "1" || fixtures === "empty";
const store = createStore();
const app = createApp(store, { mockData });
const server = serve(Number(process.env.LOOPWATCH_PORT ?? 4600), app);

function createStore() {
  if (fixtures === "1") return createFixtureStore();
  if (fixtures === "empty") return new MemorySessionStore();
  return new SqliteSessionStore(openEventStore(dataFolder()));
}

console.log(`LoopWatch server listening on ${server.url}${mockData ? " with mock data" : ""}`);
