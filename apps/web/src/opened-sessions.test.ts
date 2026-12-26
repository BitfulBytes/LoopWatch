import { afterEach, expect, it } from "bun:test";
import { fixtures } from "@loopwatch/fixtures";
import { toListed } from "@loopwatch/shared/listed-session";
import type { OpenedSessions } from "@loopwatch/shared/opened-sessions";
import { act, cleanup, renderHook } from "@testing-library/react";
import { addSessions, clearSessions, useOpenedSessions } from "./opened-sessions.ts";

const current = () => renderHook(useOpenedSessions).result.current;
const run = fixtures["clean-run"];

/** The first events of an invented session, as an older copy of its file has them. */
function copy(length = run.length): OpenedSessions {
  const events = run.slice(0, length);
  const listed = toListed("clean-run", events);
  if (!listed) throw new Error("Expected a session");
  return {
    repositories: [{ path: listed.path, sessions: [listed.summary] }],
    events: new Map([["clean-run", events]]),
  };
}

afterEach(() => {
  cleanup();
  clearSessions();
});

it("keeps the longest version of a session, whichever comes first", () => {
  addSessions(copy(3));
  addSessions(copy());
  expect(current()).toEqual(copy());
  addSessions(copy(3));
  expect(current()).toEqual(copy());
});

it("tells who uses it, and leaves what it gave before unchanged", () => {
  const { result } = renderHook(useOpenedSessions);
  const before = result.current;
  act(() => addSessions(copy()));
  expect(result.current.events.size).toBe(1);
  expect(before).toEqual({ repositories: [], events: new Map() });
  act(clearSessions);
  expect(result.current).toEqual({ repositories: [], events: new Map() });
});
