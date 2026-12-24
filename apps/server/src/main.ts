import { createApp } from "./app.ts";
import { createFixtureStore } from "./fixture-store.ts";
import { serve } from "./serve.ts";

const mockData = process.env.LOOPWATCH_FIXTURES === "1";
const app = mockData ? createApp(createFixtureStore(), { mockData }) : createApp();
const server = serve(Number(process.env.LOOPWATCH_PORT ?? 4600), app);

console.log(`LoopWatch server listening on ${server.url}${mockData ? " with mock data" : ""}`);
