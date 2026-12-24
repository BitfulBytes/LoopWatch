import { afterEach, beforeEach, expect, it } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fixtures } from "@loopwatch/fixtures";
import { createApp } from "./app.ts";
import { type EventStore, openEventStore } from "./event-store.ts";
import { serve } from "./serve.ts";
import { SqliteSessionStore } from "./sqlite-session-store.ts";

let folder: string;
let events: EventStore;
let store: SqliteSessionStore;
let server: ReturnType<typeof serve>;

function start(mockData: boolean) {
  server = serve(0, createApp(store, { mockData }));
}

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), "loopwatch-replay-"));
  events = openEventStore(folder);
  store = new SqliteSessionStore(events);
  start(true);
});

afterEach(async () => {
  await server.stop(true);
  events.close();
  rmSync(folder, { recursive: true, force: true });
});

async function replay(...args: string[]) {
  const child = Bun.spawn(["bun", join(import.meta.dir, "replay-cli.ts"), ...args], {
    env: { ...process.env, LOOPWATCH_PORT: String(server.port) },
    stdout: "pipe",
    stderr: "pipe",
  });
  const [out, err] = await Promise.all([child.stdout.text(), child.stderr.text()]);
  return { code: await child.exited, text: `${out}${err}`.trim() };
}

const storedEvents = (name: string) => store.readEvents(name, 0, 1000).map(({ event }) => event);

it.each(Object.entries(fixtures))("replays %s, and twice adds nothing", async (name, sample) => {
  const count = sample.length;
  expect(await replay(name)).toEqual({
    code: 0,
    text: `Replayed ${name}: ${count} new events, 0 already stored`,
  });
  expect(await replay(name)).toEqual({
    code: 0,
    text: `Replayed ${name}: 0 new events, ${count} already stored`,
  });

  // Moved to the present, with the same time between events.
  const replayed = storedEvents(name);
  const shift = Date.parse(replayed[0]?.receivedAt ?? "") - Date.parse(sample[0]?.receivedAt ?? "");
  const move = (time: string) => new Date(Date.parse(time) + shift).toISOString();
  expect(replayed).toEqual(
    sample.map((event) => ({
      ...event,
      occurredAt: event.occurredAt && move(event.occurredAt),
      receivedAt: move(event.receivedAt),
    })),
  );
  expect(Date.now() - Date.parse(replayed.at(-1)?.receivedAt ?? "")).toBeLessThan(10_000);
});

it("sends events one at a time with a delay, and continues where it stopped", async () => {
  const sample = fixtures["parallel-calls"];
  store.append(sample.slice(0, 2));
  const arrivals: { count: number; at: number }[] = [];
  store.subscribe("parallel-calls", () =>
    arrivals.push({ count: storedEvents("parallel-calls").length, at: performance.now() }),
  );

  const { code, text } = await replay("parallel-calls", "--delay", "0.02");

  expect(code).toBe(0);
  expect(text).toEndWith(`${sample.length - 2} new events, 2 already stored`);
  expect(arrivals.map(({ count }) => count)).toEqual(sample.slice(2).map((_, index) => index + 3));
  const elapsed = (arrivals.at(-1)?.at ?? 0) - (arrivals[0]?.at ?? 0);
  expect(elapsed).toBeGreaterThan((arrivals.length - 1) * 15);
});

it("sends nothing to a server that stores the user's own sessions", async () => {
  await server.stop(true);
  start(false);

  const { code, text } = await replay("clean-run");

  expect(code).toBe(1);
  expect(text).toContain("nothing was sent");
  expect(store.hasSession("clean-run")).toBe(false);
});

it("fails with a readable message", async () => {
  expect((await replay()).text).toStartWith("Send an invented session");
  expect((await replay("unknown")).text).toStartWith('There is no session "unknown"');
  expect((await replay("clean-run", "--delay", "soon")).text).toStartWith("--delay must be");
  await server.stop(true);
  const { code, text } = await replay("clean-run");
  expect(code).toBe(1);
  expect(text).toStartWith("No LoopWatch server at");
});
