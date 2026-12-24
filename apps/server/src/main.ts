import { createApp } from "./app.ts";
import { dataFolder } from "./data-folder.ts";
import { openEventStore } from "./event-store.ts";
import { createFixtureStore } from "./fixture-store.ts";
import { serve } from "./serve.ts";
import { SqliteSessionStore } from "./sqlite-session-store.ts";

// With mock data the database stays closed, so invented and real sessions never mix.
const mockData = process.env.LOOPWATCH_FIXTURES === "1";
const store = mockData
  ? createFixtureStore()
  : new SqliteSessionStore(openEventStore(dataFolder()));
const app = createApp(store, { mockData });
const server = serve(Number(process.env.LOOPWATCH_PORT ?? 4600), app);

console.log(`LoopWatch server listening on ${server.url}${mockData ? " with mock data" : ""}`);
