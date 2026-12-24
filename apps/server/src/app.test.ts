import { afterEach, describe, expect, it } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { testClient } from "hono/testing";
import { createApp } from "./app.ts";
import { openEventStore } from "./event-store.ts";
import { MemorySessionStore } from "./memory-session-store.ts";
import { samplePrompt } from "./sample-event.ts";
import { SqliteSessionStore } from "./sqlite-session-store.ts";

function setup(...events: Parameters<MemorySessionStore["append"]>[0]) {
  const store = new MemorySessionStore();
  store.append(events);
  const app = createApp(store);
  return { store, app, api: testClient(app).api };
}

const cleanUps: (() => void)[] = [];
afterEach(() => {
  for (const cleanUp of cleanUps.splice(0)) cleanUp();
});

/** The same, on a database in a temporary folder, as the server runs with real sessions. */
function setupSqlite(...stored: Parameters<typeof setup>) {
  const folder = mkdtempSync(join(tmpdir(), "loopwatch-app-"));
  const events = openEventStore(folder);
  cleanUps.push(() => {
    events.close();
    rmSync(folder, { recursive: true, force: true });
  });
  const store = new SqliteSessionStore(events);
  store.append(stored);
  const app = createApp(store);
  return { store, app, api: testClient(app).api };
}

it("reports health", async () => {
  const response = await setup().api.health.$get();

  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ status: "ok", mockData: false });
});

describe("ingesting events", () => {
  it("stores new events and ignores repeats", async () => {
    const { api } = setup(samplePrompt("a", 1));
    const response = await api.events.$post({
      json: { events: [samplePrompt("a", 1), samplePrompt("a", 2), samplePrompt("a", 2)] },
    });

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ stored: 1, duplicates: 2, quarantined: [] });
  });

  it("reports invalid events and stores the others", async () => {
    const { api, store } = setup();
    const response = await api.events.$post({
      json: { events: [samplePrompt("a", 1, { sequence: -1 }), samplePrompt("a", 2)] },
    });

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      stored: 1,
      duplicates: 0,
      quarantined: [{ index: 0, error: expect.stringContaining("sequence") }],
    });
    expect(store.readEvents("a", 0, 10)).toHaveLength(1);
  });

  it("rejects a body that is not a list of events", async () => {
    const { app } = setup();
    for (const body of ["{", "{}", '{"events":{}}']) {
      const response = await app.request("/api/events", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body,
      });
      expect(response.status).toBe(400);
    }
  });
});

describe.each([
  ["memory", setup],
  ["SQLite", setupSqlite],
])("reading from %s", (_, create) => {
  it("lists nothing when nothing is stored", async () => {
    const response = await create().api.sessions.$get();

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ repositories: [] });
  });

  it("lists sessions by repository, newest first", async () => {
    const other = { repository: { path: "/repos/fernlog", branch: null } };
    const { api } = create(
      samplePrompt("undated", 1, { occurredAt: null }),
      samplePrompt("old", 1),
      samplePrompt("new", 5),
      samplePrompt("newest", 9, other),
    );
    const { repositories } = await (await api.sessions.$get()).json();

    expect(repositories.map(({ path, sessions }) => [path, sessions.map(({ id }) => id)])).toEqual([
      ["/repos/fernlog", ["newest"]],
      ["/repos/tidepool", ["new", "old", "undated"]],
    ]);
  });

  describe("reading a session's events", () => {
    const read = (api: ReturnType<typeof create>["api"], sessionId: string, after?: string) =>
      api.sessions[":sessionId"].events.$get({ param: { sessionId }, query: { after } });

    it("returns the events after the cursor, each with its position", async () => {
      const { api } = create(samplePrompt("a", 1), samplePrompt("b", 1), samplePrompt("a", 2));

      expect(await (await read(api, "a")).json()).toEqual({
        events: [
          { position: 1, event: samplePrompt("a", 1) },
          { position: 3, event: samplePrompt("a", 2) },
        ],
        hasMore: false,
      });
      expect(await (await read(api, "a", "1")).json()).toEqual({
        events: [{ position: 3, event: samplePrompt("a", 2) }],
        hasMore: false,
      });
    });

    it("says when there are more", async () => {
      const { api } = create(...Array.from({ length: 501 }, (_, n) => samplePrompt("a", n)));

      const first = await read(api, "a");
      if (first.status !== 200) throw new Error("Expected a page");
      const page = await first.json();
      expect(page.events).toHaveLength(500);
      expect(page.hasMore).toBe(true);

      expect(await (await read(api, "a", "500")).json()).toMatchObject({
        events: [{ position: 501 }],
        hasMore: false,
      });
    });

    it("rejects an unknown session and an invalid cursor", async () => {
      const { api } = create(samplePrompt("a", 1));

      const unknown = await read(api, "nope");
      expect(unknown.status).toBe(404);
      expect(await unknown.json()).toEqual({ error: "Unknown session" });
      expect((await read(api, "a", "-1")).status).toBe(400);
    });
  });
});

/** Opens a stream, and reads one server-sent event at a time. */
async function openStream(app: ReturnType<typeof createApp>, path: string, lastEventId?: string) {
  const response = await app.request(path, {
    headers: lastEventId === undefined ? {} : { "Last-Event-ID": lastEventId },
  });
  expect(response.headers.get("Content-Type")).toBe("text/event-stream");
  const reader = (response.body as ReadableStream<Uint8Array>).getReader();
  const decoder = new TextDecoder();
  let text = "";
  return {
    close: () => reader.cancel(),
    async next() {
      while (!text.includes("\n\n")) {
        const { done, value } = await reader.read();
        if (done) return null;
        text += decoder.decode(value, { stream: true });
      }
      const end = text.indexOf("\n\n");
      const lines = text.slice(0, end).split("\n");
      text = text.slice(end + 2);
      const field = (name: string) =>
        lines.find((line) => line.startsWith(`${name}: `))?.slice(name.length + 2);
      return { id: field("id"), data: JSON.parse(field("data") ?? "null") };
    },
  };
}

describe.each([
  ["memory", setup],
  ["SQLite", setupSqlite],
])("streaming the session list from %s", (_, create) => {
  const open = (app: ReturnType<typeof createApp>) => openStream(app, "/api/sessions/stream");
  /** A prompt that was sent this long ago. */
  const promptAgo = (sessionId: string, n: number, ms: number) => {
    const at = new Date(Date.now() - ms).toISOString();
    return samplePrompt(sessionId, n, { occurredAt: at, receivedAt: at });
  };
  const IDLE_AFTER_MS = 10 * 60 * 1000;

  it("sends the whole list, then only new and changed sessions", async () => {
    const { app, api, store } = create(samplePrompt("a", 2), samplePrompt("b", 1));
    const stream = await open(app);
    const { repositories } = await (await api.sessions.$get()).json();
    expect((await stream.next())?.data).toEqual({ type: "all", repositories });

    const next = stream.next();
    store.append([samplePrompt("new", 3)]);
    expect((await next)?.data).toMatchObject({
      type: "changed",
      sessions: [{ path: "/repos/tidepool", summary: { id: "new", firstPrompt: "Prompt 3" } }],
    });

    store.append([samplePrompt("a", 5)]);
    expect((await stream.next())?.data).toMatchObject({
      type: "changed",
      sessions: [{ summary: { id: "a", durationMs: 3000 } }],
    });
    await stream.close();
  });

  it("gathers what changes within a second into one message", async () => {
    const { app, store } = create();
    const stream = await open(app);
    await stream.next();

    const first = stream.next();
    store.append([samplePrompt("a", 1)]);
    await first;
    const sentAt = performance.now();
    store.append([samplePrompt("a", 2)]);
    store.append([samplePrompt("b", 1)]);
    store.append([samplePrompt("a", 4)]);
    expect((await stream.next())?.data.sessions).toMatchObject([
      { summary: { id: "a", durationMs: 3000 } },
      { summary: { id: "b" } },
    ]);
    expect(performance.now() - sentAt).toBeGreaterThan(900);
    await stream.close();
  });

  it("says when a session becomes idle, without a new event", async () => {
    const { app } = create(
      promptAgo("quiet", 1, IDLE_AFTER_MS - 300),
      promptAgo("busy", 1, 0),
      samplePrompt("old", 1),
    );
    const stream = await open(app);
    expect((await stream.next())?.data.repositories[0].sessions).toMatchObject([
      { id: "busy", status: "active" },
      { id: "quiet", status: "active" },
      { id: "old", status: "idle" },
    ]);
    const { data } = (await stream.next()) ?? {};
    expect(data).toMatchObject({
      type: "changed",
      sessions: [{ summary: { id: "quiet", status: "idle" } }],
    });
    expect(data.sessions).toHaveLength(1);
    await stream.close();
  });

  it("sends what was missed after a reconnect", async () => {
    const { app, store } = create(samplePrompt("a", 1));
    const before = await open(app);
    await before.next();
    await before.close();
    store.append([samplePrompt("a", 2), samplePrompt("b", 3)]);

    const after = await open(app);
    expect((await after.next())?.data).toMatchObject({
      type: "all",
      repositories: [{ sessions: [{ id: "b" }, { id: "a", durationMs: 1000 }] }],
    });
    await after.close();
  });
});

describe("streaming a session", () => {
  const open = (app: ReturnType<typeof createApp>, query = "", lastEventId?: string) =>
    openStream(app, `/api/sessions/a/stream${query}`, lastEventId);

  it("sends stored events, then new ones as they arrive", async () => {
    const { app, store } = setup(samplePrompt("a", 1), samplePrompt("a", 2));
    const stream = await open(app, "?after=1");

    expect(await stream.next()).toEqual({
      id: "2",
      data: { position: 2, event: samplePrompt("a", 2) },
    });
    const next = stream.next();
    store.append([samplePrompt("b", 1), samplePrompt("a", 3)]);
    expect(await next).toMatchObject({ id: "4", data: { position: 4 } });
    await stream.close();
  });

  it("prefers Last-Event-ID over the cursor in the URL", async () => {
    const { app } = setup(samplePrompt("a", 1), samplePrompt("a", 2), samplePrompt("a", 3));
    const stream = await open(app, "?after=1", "2");

    expect(await stream.next()).toMatchObject({ id: "3" });
    await stream.close();
  });

  it("sends exactly the missed events after a reconnect", async () => {
    const { app, store } = setupSqlite();
    const prompts = (from: number, to: number) =>
      Array.from({ length: to - from + 1 }, (_, index) => samplePrompt("a", from + index));
    store.append(prompts(1, 3));

    // The connection drops when the client has two of the three events.
    const before = await open(app, "?after=0");
    expect([(await before.next())?.id, (await before.next())?.id]).toEqual(["1", "2"]);
    await before.close();

    // More than one page is missed. Another session takes position 4, and event 3 is repeated.
    store.append([samplePrompt("b", 1), ...prompts(3, 600)]);

    // The browser reconnects to the same URL.
    const after = await open(app, "?after=0", "2");
    const received = [];
    for (let n = 3; n <= 600; n++) received.push((await after.next())?.data);
    expect(received).toEqual([
      { position: 3, event: samplePrompt("a", 3) },
      ...prompts(4, 600).map((event, index) => ({ position: 5 + index, event })),
    ]);

    // Nothing was left over: the next message is the next new event.
    store.append(prompts(601, 601));
    expect((await after.next())?.data.event).toEqual(samplePrompt("a", 601));
    await after.close();
  });

  it("rejects an unknown session", async () => {
    expect((await setup().app.request("/api/sessions/a/stream")).status).toBe(404);
  });
});
