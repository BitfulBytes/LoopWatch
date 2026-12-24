import { createApp } from "./app.ts";
import { captureTranscripts } from "./capture.ts";
import { dataFolder } from "./data-folder.ts";
import { openEventStore } from "./event-store.ts";
import { createFixtureStore } from "./fixture-store.ts";
import { MemorySessionStore } from "./memory-session-store.ts";
import { listRepositories } from "./repositories.ts";
import { serve } from "./serve.ts";
import type { SessionStore } from "./session-store.ts";
import { SqliteSessionStore } from "./sqlite-session-store.ts";
import { addWebApp } from "./web-app.ts";

// With mock data the database stays closed and nothing is followed, so invented and real sessions
// never mix. "1" starts with every invented session, "empty" with none, so that they can be replayed.
const fixtures = process.env.LOOPWATCH_FIXTURES;
if (fixtures === "1") await start(createFixtureStore(), true);
else if (fixtures === "empty") await start(new MemorySessionStore(), true);
else await startCapturing();

async function start(store: SessionStore, mockData: boolean) {
  const port = Number(process.env.LOOPWATCH_PORT ?? 4600);
  const app = createApp(store, { mockData });
  // Set by `bun run start`. During development Vite serves the web app instead.
  const webFolder = process.env.LOOPWATCH_WEB_FOLDER;
  if (webFolder) await addWebApp(app, webFolder);
  const server = serve(port, app);
  const running = webFolder ? "LoopWatch is running at" : "LoopWatch server listening on";
  console.log(`${running} ${server.url}${mockData ? " with mock data" : ""}`);
}

async function startCapturing() {
  const folder = dataFolder();
  const events = openEventStore(folder);
  const sessions = new SqliteSessionStore(events);
  // First, because it fails when the port is taken.
  await start(sessions, false);
  // Stopping needs no care: each batch is stored completely or not at all.
  captureTranscripts({ dataFolder: folder, events, sessions });
  if (listRepositories(folder).every(({ removed }) => removed)) {
    console.log("No repositories chosen yet. Add one: bun run repos add <folder>");
  }
}
