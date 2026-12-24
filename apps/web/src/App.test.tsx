import { afterEach, beforeEach, describe, expect, it, vi } from "bun:test";
import { fixtures } from "@loopwatch/fixtures";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { App } from "./App.tsx";
import type { StoredEvent } from "./session-stream.ts";
import type { SessionSummary } from "./use-session-list.ts";

/** Stands in for the browser's own, which the test DOM lacks. */
class FakeEventSource {
  static readonly CLOSED = 2;
  static opened: FakeEventSource[] = [];
  readyState = 1;
  onmessage?: (message: { data: string }) => void;
  onopen?: () => void;
  onerror?: () => void;

  constructor(readonly url: string) {
    FakeEventSource.opened.push(this);
  }

  close() {
    this.readyState = FakeEventSource.CLOSED;
  }
}

function openedStream(): FakeEventSource {
  const stream = FakeEventSource.opened.at(-1);
  if (!stream) throw new Error("No stream was opened");
  return stream;
}

function receive(message: StoredEvent) {
  act(() => openedStream().onmessage?.({ data: JSON.stringify(message) }));
}

const stored: StoredEvent[] = fixtures["clean-run"].map((event, index) => ({
  position: index + 1,
  event,
}));

/** An idle session that only answered, except for what is given. */
function summary(known: Partial<SessionSummary> & { id: string }): SessionSummary {
  return {
    status: "idle",
    startedAt: null,
    durationMs: null,
    outcome: "answered",
    outcomeReason: "Answered",
    outcomeDetail: null,
    firstPrompt: null,
    failedSteps: 0,
    waitingMs: null,
    segments: [],
    ...known,
  };
}

const list = {
  repositories: [
    {
      path: "/work/bookshop-api",
      sessions: [
        summary({ id: "clean-run" }),
        summary({ id: "long-pause", firstPrompt: "Speed up the search" }),
      ],
    },
  ],
};

/** Answers by path and query. Anything else is a 404, as on the server. */
function serve(responses: Record<string, unknown>) {
  const requested: string[] = [];
  vi.stubGlobal("fetch", async (input: string) => {
    requested.push(input);
    return input in responses
      ? Response.json(responses[input])
      : Response.json({ error: "Unknown session" }, { status: 404 });
  });
  return requested;
}

function open(path: string) {
  window.history.replaceState(null, "", path);
  render(<App />);
}

const heading = (name: string) => screen.findByRole("heading", { level: 1, name });
const rows = async () =>
  within(await screen.findByRole("list", { name: "Timeline" })).findAllByRole("listitem");
/** The timeline's row IDs, which are the IDs of the events they start with. */
const rowIds = async () => (await rows()).map((item) => item.id);
const idsOf = (events: StoredEvent[]) => events.map(({ event }) => event.id);

beforeEach(() => {
  FakeEventSource.opened = [];
  vi.stubGlobal("EventSource", FakeEventSource);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("session list", () => {
  it("links to each session, named by its first prompt when known", async () => {
    serve({ "/api/sessions": list });
    open("/");

    expect(await screen.findByRole("heading", { name: "bookshop-api" })).toBeDefined();
    const links = within(screen.getByRole("main")).getAllByRole("link");
    expect(links.map((link) => [link.textContent, link.getAttribute("href")])).toEqual([
      ["clean-run", "/sessions/clean-run"],
      ["Speed up the search", "/sessions/long-pause"],
    ]);
  });

  it("says what to do when there are none", async () => {
    serve({ "/api/sessions": { repositories: [] } });
    open("/");
    expect(await screen.findByRole("heading", { name: "No sessions yet" })).toBeDefined();
    expect(screen.getByText("bun run repos add <folder>")).toBeDefined();
  });

  it("says when the server cannot be reached", async () => {
    vi.stubGlobal("fetch", () => Promise.reject(new Error("offline")));
    open("/");
    expect(await screen.findByText(/Could not load sessions/)).toBeDefined();
  });

  it("opens a session, and goes back", async () => {
    serve({
      "/api/sessions": list,
      "/api/sessions/clean-run/events?after=0": { events: stored, hasMore: false },
    });
    open("/");
    fireEvent.click(await screen.findByRole("link", { name: "clean-run" }));
    expect(await heading("Let customers filter the book list by language.")).toBeDefined();

    fireEvent.click(screen.getByRole("link", { name: "bookshop-api" }));
    expect(await heading("Sessions")).toBeDefined();
    expect(openedStream().readyState).toBe(FakeEventSource.CLOSED);
  });
});

describe("session view", () => {
  it("reads every page, then follows from the last position", async () => {
    const requested = serve({
      "/api/sessions/clean-run/events?after=0": { events: stored.slice(0, 2), hasMore: true },
      "/api/sessions/clean-run/events?after=2": { events: stored.slice(2, 4), hasMore: false },
    });
    open("/sessions/clean-run");

    expect(await rowIds()).toEqual(idsOf(stored.slice(0, 4)));
    expect(requested.filter((path) => path.includes("events"))).toHaveLength(2);
    expect(openedStream().url).toBe("/api/sessions/clean-run/stream?after=4");
  });

  it("adds live events, and replaces one that arrives again", async () => {
    const [first, second, third] = stored as [StoredEvent, StoredEvent, StoredEvent];
    serve({
      "/api/sessions/clean-run/events?after=0": { events: [first, second], hasMore: false },
    });
    open("/sessions/clean-run");
    await rowIds();

    receive(third);
    receive({
      ...second,
      position: 4,
      event: { ...second.event, payload: { text: "Changed" } },
    } as StoredEvent);
    // An older version never replaces a newer one.
    receive(second);

    expect(await rowIds()).toEqual(idsOf([first, second, third]));
    expect((await rows())[1]?.textContent).toContain("Changed");
  });

  it("puts a late event in its place, also in the title", async () => {
    const [started, prompt, ...later] = stored as [StoredEvent, StoredEvent, ...StoredEvent[]];
    const shown = [started, ...later.slice(0, 2)];
    serve({ "/api/sessions/clean-run/events?after=0": { events: shown, hasMore: false } });
    open("/sessions/clean-run");
    await heading("clean-run");

    receive({ ...prompt, position: 100 });
    expect(await rowIds()).toEqual(idsOf([started, prompt, ...later.slice(0, 2)]));
    await heading("Let customers filter the book list by language.");
  });

  it("shows the connection, and continues without duplicates after a reconnect", async () => {
    const [first, second, third] = stored as [StoredEvent, StoredEvent, StoredEvent];
    serve({ "/api/sessions/clean-run/events?after=0": { events: [first], hasMore: false } });
    open("/sessions/clean-run");
    await rowIds();
    const stream = openedStream();
    expect(screen.getByText("Connecting…")).toBeDefined();
    act(() => stream.onopen?.());
    expect(screen.getByText("Connected")).toBeDefined();
    receive(second);

    stream.readyState = 0;
    act(() => stream.onerror?.());
    expect(screen.getByText("Reconnecting…")).toBeDefined();
    expect(await rowIds()).toEqual(idsOf([first, second]));

    stream.readyState = 1;
    act(() => stream.onopen?.());
    receive(second);
    receive(third);
    expect(screen.getByText("Connected")).toBeDefined();
    expect(await rowIds()).toEqual(idsOf([first, second, third]));
    // The browser reconnects by itself. A second stream would send everything twice.
    expect(FakeEventSource.opened).toHaveLength(1);
  });

  it("says when live updates stop for good", async () => {
    serve({ "/api/sessions/clean-run/events?after=0": { events: stored, hasMore: false } });
    open("/sessions/clean-run");
    await rowIds();
    const stream = openedStream();

    stream.readyState = FakeEventSource.CLOSED;
    act(() => stream.onerror?.());
    expect(screen.getByText("Disconnected")).toBeDefined();
    expect(screen.getByText(/Live updates stopped/)).toBeDefined();
  });

  it.each(["a/b?c", "%41", "100%", "a b"])("opens the session whose ID is %j", async (id) => {
    const session = summary({ id, firstPrompt: "Odd ID" });
    const path = `/api/sessions/${encodeURIComponent(id)}`;
    serve({
      "/api/sessions": { repositories: [{ path: "/work/bookshop-api", sessions: [session] }] },
      [`${path}/events?after=0`]: { events: stored, hasMore: false },
    });
    open("/");
    fireEvent.click(await screen.findByRole("link", { name: "Odd ID" }));

    await heading("Let customers filter the book list by language.");
    expect(openedStream().url).toBe(`${path}/stream?after=${stored.length}`);
  });

  describe("of a fork", () => {
    const events = fixtures["forked-session"].map((event, index) => ({
      position: index + 1,
      event,
    }));
    const page = { "/api/sessions/forked-session/events?after=0": { events, hasMore: false } };

    it("is named by its own first prompt, and links to its parent by name", async () => {
      const parent = summary({ id: "clean-run", firstPrompt: "Filter by language" });
      serve({
        ...page,
        "/api/sessions": { repositories: [{ path: "/work/bookshop-api", sessions: [parent] }] },
        "/api/sessions/clean-run/events?after=0": { events: stored, hasMore: false },
      });
      open("/sessions/forked-session");
      await heading("Now let customers filter by price as well.");
      fireEvent.click(await screen.findByRole("link", { name: "Filter by language" }));
      await heading("Let customers filter the book list by language.");
    });

    it("says when its parent is not stored", async () => {
      serve({ ...page, "/api/sessions": { repositories: [] } });
      open("/sessions/forked-session");
      expect(
        await screen.findByText("Forked from session clean-ru, which LoopWatch has not stored"),
      ).toBeDefined();
    });
  });

  it("says when the session is unknown", async () => {
    serve({});
    open("/sessions/nope");
    expect(await screen.findByText("LoopWatch has no session with this ID")).toBeDefined();
  });

  it("says when the server fails", async () => {
    vi.stubGlobal("fetch", async () => new Response("nope", { status: 500 }));
    open("/sessions/clean-run");
    expect(await screen.findByText(/Could not load this session/)).toBeDefined();
  });
});

it("labels mock data only when the server says so", async () => {
  serve({ "/api/health": { status: "ok", mockData: true }, "/api/sessions": list });
  open("/");
  expect(await screen.findByText("Mock data")).toBeDefined();
  cleanup();

  serve({ "/api/health": { status: "ok", mockData: false }, "/api/sessions": list });
  open("/");
  await screen.findByRole("heading", { name: "bookshop-api" });
  expect(screen.queryByText("Mock data")).toBeNull();
});

it("has a page for unknown addresses", async () => {
  serve({});
  open("/nope");
  expect(await heading("Not found")).toBeDefined();
});
