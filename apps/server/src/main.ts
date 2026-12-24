import { createApp } from "./app.ts";
import { captureTranscripts } from "./capture.ts";
import { dataFolder } from "./data-folder.ts";
import { openEventStore } from "./event-store.ts";
import { createFixtureStore } from "./fixture-store.ts";
import { listRepositories } from "./repositories.ts";
import { serve } from "./serve.ts";
import { SqliteSessionStore } from "./sqlite-session-store.ts";

const port = Number(process.env.LOOPWATCH_PORT ?? 4600);

if (process.env.LOOPWATCH_FIXTURES === "1") {
  // The database stays closed and nothing is followed, so invented and real sessions never mix.
  const server = serve(port, createApp(createFixtureStore(), { mockData: true }));
  console.log(`LoopWatch server listening on ${server.url} with mock data`);
} else {
  const folder = dataFolder();
  const events = openEventStore(folder);
  const sessions = new SqliteSessionStore(events);
  const server = serve(port, createApp(sessions));
  console.log(`LoopWatch server listening on ${server.url}`);
  // Stopping needs no care: each batch is stored completely or not at all.
  captureTranscripts({ dataFolder: folder, events, sessions });
  if (listRepositories(folder).every(({ removed }) => removed)) {
    console.log("No repositories chosen yet. Add one: bun run repos add <folder>");
  }
}
