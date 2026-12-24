import { expect, it } from "bun:test";
import { fixtures } from "@loopwatch/fixtures";
import { testClient } from "hono/testing";
import { createApp } from "./app.ts";
import { createFixtureStore } from "./fixture-store.ts";

const { api } = testClient(createApp(createFixtureStore(), { mockData: true }));

it("lists every fixture session under its repository", async () => {
  const { repositories } = await (await api.sessions.$get()).json();

  expect(repositories.map(({ path }) => path).toSorted()).toEqual([
    "/work/bookshop-api",
    "/work/recipe-box",
  ]);
  const ids = repositories.flatMap(({ sessions }) => sessions.map(({ id }) => id));
  expect(ids.toSorted()).toEqual(Object.keys(fixtures).toSorted());
});

it("has a session that is running now", async () => {
  const { repositories } = await (await api.sessions.$get()).json();
  const running = repositories
    .flatMap(({ sessions }) => sessions)
    .filter(({ status }) => status === "active");
  expect(running).toMatchObject([{ id: "running-session", outcomeReason: "Running bun test" }]);
});

const fixed = Object.entries(fixtures).filter(([name]) => name !== "running-session");

it.each(fixed)("serves all events of %s", async (sessionId, events) => {
  const response = await api.sessions[":sessionId"].events.$get({
    param: { sessionId },
    query: {},
  });
  if (response.status !== 200) throw new Error("Expected a page");

  expect((await response.json()).events.map(({ event }) => event)).toEqual([...events]);
});

it("says that its data is invented", async () => {
  expect(await (await api.health.$get()).json()).toEqual({ status: "ok", mockData: true });
});
