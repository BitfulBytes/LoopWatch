import { afterEach, describe, expect, it, type Mock, spyOn } from "bun:test";
import { type FixtureName, fixtures } from "@loopwatch/fixtures";
import type { AgentEvent } from "@loopwatch/shared";
import { groupByRepository } from "@loopwatch/shared/group-by-repository";
import { toListed } from "@loopwatch/shared/listed-session";
import type { OpenedSessions } from "@loopwatch/shared/opened-sessions";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { App } from "./App.tsx";
import { openedFixtures } from "./opened-fixtures.ts";
import { clearSessions, openSessions } from "./opened-sessions.ts";

type Sessions = Record<string, readonly AgentEvent[]>;

const opened = (sessions: Sessions): OpenedSessions => ({
  repositories: groupByRepository(
    Object.entries(sessions).flatMap(([id, events]) => toListed(id, events) ?? []),
  ),
  events: new Map(Object.entries(sessions)),
});
const openAll = (sessions: Sessions) => act(() => openSessions(opened(sessions)));
const openFixtures = (...names: FixtureName[]) =>
  openAll(Object.fromEntries(names.map((name) => [name, fixtures[name]])));

function open(path: string) {
  window.history.replaceState(null, "", path);
  render(<App />);
}

const LANDING_TITLE = /^See what Claude.Code did, step by step$/;
const FILTER_BY_LANGUAGE = "Let customers filter the book list by language.";
const FILTER_BY_PRICE = "Now let customers filter by price as well.";
const heading = (name: string | RegExp) => screen.getByRole("heading", { level: 1, name });
const links = () => within(screen.getByRole("main")).getAllByRole("link");
const names = () => links().map((link) => link.textContent);
/** The timeline's row IDs, which are the IDs of the events they start with. */
const rowIds = () =>
  within(screen.getByRole("list", { name: "Timeline" }))
    .getAllByRole("listitem")
    .map((item) => item.id);

afterEach(() => {
  cleanup();
  clearSessions();
});

describe("session list", () => {
  it("links to each session, by its title", () => {
    openFixtures("clean-run", "forked-session");
    open("/");
    expect(screen.getByRole("heading", { name: "bookshop-api" })).toBeDefined();
    expect(links().map((link) => [link.textContent, link.getAttribute("href")])).toEqual([
      [FILTER_BY_PRICE, "/sessions/forked-session"],
      [FILTER_BY_LANGUAGE, "/sessions/clean-run"],
    ]);
  });

  it("gives way to the landing page when none are open, also after clearing them", () => {
    open("/");
    expect(heading(LANDING_TITLE)).toBeDefined();
    openFixtures("clean-run");
    expect(names()).toEqual([FILTER_BY_LANGUAGE]);
    act(clearSessions);
    expect(heading(LANDING_TITLE)).toBeDefined();
  });

  it("puts added sessions in their place, and keeps the focus", () => {
    openFixtures("clean-run");
    open("/");
    const [link] = links();
    link?.focus();
    openFixtures("clean-run", "forked-session");
    expect(names()).toEqual([FILTER_BY_PRICE, FILTER_BY_LANGUAGE]);
    expect(document.activeElement).toBe(link as HTMLElement);
  });

  it("opens a session, and goes back to the same list", () => {
    openFixtures("clean-run");
    open("/");
    fireEvent.click(screen.getByRole("link", { name: FILTER_BY_LANGUAGE }));
    expect(heading(FILTER_BY_LANGUAGE)).toBeDefined();
    expect(document.title).toBe(`${FILTER_BY_LANGUAGE} · LoopWatch`);

    fireEvent.click(screen.getByRole("link", { name: "bookshop-api" }));
    expect(heading("Sessions")).toBeDefined();
    expect(names()).toEqual([FILTER_BY_LANGUAGE]);
  });
});

describe("session view", () => {
  it("shows a longer version of the session when that is opened", () => {
    const events = fixtures["clean-run"];
    openAll({ "clean-run": events.slice(0, 2) });
    open("/sessions/clean-run");
    expect(rowIds()).toEqual(events.slice(0, 2).map(({ id }) => id));
    openAll({ "clean-run": events.slice(0, 4) });
    expect(rowIds()).toEqual(events.slice(0, 4).map(({ id }) => id));
  });

  it.each(["a/b?c", "%41", "100%", "a b"])("opens the session whose ID is %j", (id) => {
    openAll({ [id]: fixtures["clean-run"] });
    open("/");
    fireEvent.click(screen.getByRole("link", { name: FILTER_BY_LANGUAGE }));
    expect(rowIds()).not.toBeEmpty();
  });

  it("links a fork to its parent by name", () => {
    openFixtures("clean-run", "forked-session");
    open("/sessions/forked-session");
    expect(heading(FILTER_BY_PRICE)).toBeDefined();
    fireEvent.click(screen.getByRole("link", { name: FILTER_BY_LANGUAGE }));
    expect(heading(FILTER_BY_LANGUAGE)).toBeDefined();
  });

  it("says when a fork's parent is not open", () => {
    openFixtures("forked-session");
    open("/sessions/forked-session");
    expect(screen.getByText("Forked from session clean-ru, which is not open")).toBeDefined();
  });

  it("explains an address whose session is not open, and links to the start page", () => {
    open("/sessions/clean-run");
    expect(screen.getByText("This session is no longer open")).toBeDefined();
    fireEvent.click(screen.getByRole("link", { name: "Go to the start page" }));
    expect(heading(LANDING_TITLE)).toBeDefined();
  });
});

describe("the example", () => {
  const EXAMPLE_TITLE =
    "Late evening orders show up under the wrong day in the daily sales report.";

  it("opens from the landing page, and goes back to it", () => {
    open("/");
    fireEvent.click(screen.getByRole("link", { name: `View the example: ${EXAMPLE_TITLE}` }));
    expect(window.location.pathname).toBe("/example");
    expect(heading(EXAMPLE_TITLE)).toBeDefined();
    expect(rowIds().length).toBeGreaterThan(40);
    expect(screen.queryByText(/subagent work is missing/)).toBeNull();

    fireEvent.click(screen.getByRole("link", { name: "LoopWatch" }));
    expect(heading(LANDING_TITLE)).toBeDefined();
  });

  it("opens at its own address, and says that it is an example", () => {
    open("/example");
    expect(heading(EXAMPLE_TITLE)).toBeDefined();
    expect(screen.getByText("Example")).toBeDefined();
  });

  it("is offered when a session is not open", () => {
    open("/sessions/clean-run");
    fireEvent.click(screen.getByRole("link", { name: "View the example" }));
    expect(heading(EXAMPLE_TITLE)).toBeDefined();
  });

  it("is not in the list of open sessions", () => {
    openFixtures("clean-run");
    open("/example");
    fireEvent.click(screen.getByRole("link", { name: "LoopWatch" }));
    expect(names()).toEqual([FILTER_BY_LANGUAGE]);
  });
});

it("shows every invented session without a request", () => {
  const fetched: Mock<typeof fetch> = spyOn(globalThis, "fetch");
  act(() => openSessions(openedFixtures));
  open("/");
  expect(links()).toHaveLength(Object.keys(fixtures).length);
  cleanup();
  open("/sessions/clean-run");
  expect(rowIds()).not.toBeEmpty();
  expect(fetched).not.toHaveBeenCalled();
  fetched.mockRestore();
});

it("labels mock data", () => {
  render(<App mockData />);
  expect(screen.getByText("Mock data")).toBeDefined();
  cleanup();
  render(<App />);
  expect(screen.queryByText("Mock data")).toBeNull();
});

it("has a page for unknown addresses", () => {
  open("/nope");
  expect(heading("Not found")).toBeDefined();
});
