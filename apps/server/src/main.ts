import { dataFolder } from "./data-folder.ts";
import { openEventStore } from "./event-store.ts";
import { serve } from "./serve.ts";
import { SqliteSessionStore } from "./sqlite-session-store.ts";

const store = new SqliteSessionStore(openEventStore(dataFolder()));
const server = serve(Number(process.env.LOOPWATCH_PORT ?? 4600), store);

console.log(`LoopWatch server listening on ${server.url}`);
