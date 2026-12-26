import { afterEach, beforeEach, describe, expect, it, vi } from "bun:test";
import { fixtures } from "@loopwatch/fixtures";
import type { SessionSummary } from "@loopwatch/shared/session-summary";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { App } from "./App.tsx";
import type { SessionListMessage, StoredEvent } from "./session-stream.ts";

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

function receive(message: StoredEvent | SessionListMessage) {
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
    title: null,
    failedSteps: 0,
    waitingMs: null,
    segments: [],
    ...known,
  };
}

const allSessions = (...sessions: SessionSummary[]): SessionListMessage => ({
  type: "all",
  repositories: sessions.length === 0 ? [] : [{ path: "/work/bookshop-api", sessions }],
});

const list = allSessions(
  summary({ id: "clean-run" }),
  summary({ id: "long-pause", title: "Speed up the search" }),
);

/** Opens the page with the session list, and answers its stream. */
function openList(message: SessionListMessage) {
  open("/");
  receive(message);
}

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
  const links = () => within(screen.getByRole("main")).getAllByRole("link");
  const names = () => links().map((link) => link.textContent);

  it("links to each session, named by its first prompt when known", async () => {
    serve({});
    openList(list);

    expect(openedStream().url).toBe("/api/sessions/stream");
    expect(screen.getByRole("heading", { name: "bookshop-api" })).toBeDefined();
    expect(links().map((link) => [link.textContent, link.getAttribute("href")])).toEqual([
      ["clean-run", "/sessions/clean-run"],
      ["Speed up the search", "/sessions/long-pause"],
    ]);
  });

  it("says what to do when there are none", async () => {
    serve({});
    openList(allSessions());
    expect(await screen.findByRole("heading", { name: "No sessions yet" })).toBeDefined();
    expect(screen.getByText("bun run repos add <folder>")).toBeDefined();
  });

  it("says when the server cannot be reached, and loads once it can", () => {
    serve({});
    open("/");
    expect(screen.getByText("Loading sessions…")).toBeDefined();
    const stream = openedStream();
    stream.readyState = 0;
    act(() => stream.onerror?.());
    expect(screen.getByText(/Could not load sessions/)).toBeDefined();

    stream.readyState = 1;
    act(() => stream.onopen?.());
    receive(list);
    expect(names()).toEqual(["clean-run", "Speed up the search"]);
  });

  it("adds a new session in its place, and shows the first one of all", () => {
    serve({});
    openList(allSessions());
    const at = (hour: number) => new Date(2026, 0, 1, hour).toISOString();
    const added = (path: string, id: string, hour: number) =>
      receive({
        type: "changed",
        sessions: [{ path, summary: summary({ id, startedAt: at(hour) }) }],
      });

    added("/work/bookshop-api", "first", 9);
    expect(names()).toEqual(["first"]);
    added("/work/bookshop-api", "second", 10);
    expect(names()).toEqual(["second", "first"]);
    // The repository with the newest session comes first.
    added("/work/recipe-box", "third", 11);
    expect(names()).toEqual(["third", "second", "first"]);
  });

  it("changes only the row of a session that went on or became idle, and keeps the focus", () => {
    serve({});
    const working = summary({
      id: "clean-run",
      title: "Fix it",
      status: "active",
      outcome: "working",
      outcomeReason: "Running bun test",
    });
    const other = summary({ id: "other" });
    openList(allSessions(working, other));
    const [link, otherLink] = links();
    link?.focus();
    const change = (changes: Partial<SessionSummary>) =>
      receive({
        type: "changed",
        sessions: [{ path: "/work/bookshop-api", summary: { ...working, ...changes } }],
      });

    change({ outcomeReason: "Running bun run build" });
    expect(screen.getByText("Running bun run build")).toBeDefined();
    expect(screen.queryByText("Running bun test")).toBeNull();
    change({ status: "idle", outcome: "answered", outcomeReason: "Answered" });
    expect(screen.queryByRole("img", { name: "Working now" })).toBeNull();
    // A repository with a newer session moves this one down.
    receive({
      type: "changed",
      sessions: [
        { path: "/work/recipe-box", summary: summary({ id: "new", startedAt: "2026-01-01" }) },
      ],
    });

    expect(names()).toEqual(["new", "Fix it", "other"]);
    expect(links().slice(1)).toEqual([link, otherLink] as HTMLElement[]);
    expect(document.activeElement).toBe(link as HTMLElement);
  });

  it("shows the connection, and catches up after a reconnect", () => {
    serve({});
    openList(list);
    const stream = openedStream();
    expect(screen.getByText("Connected")).toBeDefined();

    stream.readyState = 0;
    act(() => stream.onerror?.());
    expect(screen.getByText("Reconnecting…")).toBeDefined();
    expect(names()).toEqual(["clean-run", "Speed up the search"]);

    stream.readyState = 1;
    act(() => stream.onopen?.());
    receive(allSessions(summary({ id: "missed" }), summary({ id: "clean-run" })));
    expect(screen.getByText("Connected")).toBeDefined();
    expect(names()).toEqual(["missed", "clean-run"]);
    expect(FakeEventSource.opened).toHaveLength(1);

    stream.readyState = FakeEventSource.CLOSED;
    act(() => stream.onerror?.());
    expect(screen.getByText("Disconnected")).toBeDefined();
    expect(screen.getByText(/Live updates stopped/)).toBeDefined();
    expect(names()).toEqual(["missed", "clean-run"]);
  });

  it("opens a session, and goes back", async () => {
    serve({ "/api/sessions/clean-run/events?after=0": { events: stored, hasMore: false } });
    openList(list);
    const listStream = openedStream();
    fireEvent.click(await screen.findByRole("link", { name: "clean-run" }));
    expect(await heading("Let customers filter the book list by language.")).toBeDefined();
    expect(listStream.readyState).toBe(FakeEventSource.CLOSED);
    const sessionStream = openedStream();

    fireEvent.click(screen.getByRole("link", { name: "bookshop-api" }));
    expect(await heading("Sessions")).toBeDefined();
    expect(sessionStream.readyState).toBe(FakeEventSource.CLOSED);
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

  it("takes over a new name, also in the browser tab", async () => {
    serve({ "/api/sessions/clean-run/events?after=0": { events: stored, hasMore: false } });
    open("/sessions/clean-run");
    await heading("Let customers filter the book list by language.");

    const last = stored.at(-1) as StoredEvent;
    const event = { ...last.event, id: "clean-run:n1:session.named", type: "session.named" };
    const named = { ...event, callId: null, payload: { name: "Language filter" } };
    receive({ position: 100, event: named } as StoredEvent);
    await heading("Language filter");
    expect(document.title).toBe("Language filter · LoopWatch");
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
    const session = summary({ id, title: "Odd ID" });
    const path = `/api/sessions/${encodeURIComponent(id)}`;
    serve({ [`${path}/events?after=0`]: { events: stored, hasMore: false } });
    openList(allSessions(session));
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
      const parent = summary({ id: "clean-run", title: "Filter by language" });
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
  serve({ "/api/health": { status: "ok", mockData: true } });
  openList(list);
  expect(await screen.findByText("Mock data")).toBeDefined();
  cleanup();

  serve({ "/api/health": { status: "ok", mockData: false } });
  openList(list);
  await screen.findByRole("heading", { name: "bookshop-api" });
  expect(screen.queryByText("Mock data")).toBeNull();
});

it("has a page for unknown addresses", async () => {
  serve({});
  open("/nope");
  expect(await heading("Not found")).toBeDefined();
});
