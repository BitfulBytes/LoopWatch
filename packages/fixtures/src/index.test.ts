import { describe, expect, it } from "bun:test";
import { type AgentEvent, agentEventSchema } from "@loopwatch/shared";
import { fixtures } from "./index.ts";

const sessions: [string, readonly AgentEvent[]][] = Object.entries(fixtures);

describe.each(sessions)("%s", (name, events) => {
  it("has only valid events", () => {
    for (const event of events) expect(agentEventSchema.parse(event)).toEqual(event);
  });

  it("has unique event IDs", () => {
    expect(new Set(events.map((event) => event.id)).size).toBe(events.length);
  });

  it("links parents and launching calls to events in the same file", () => {
    const byId = new Map(events.map((event) => [event.id, event]));
    const callIds = new Set(events.map((event) => event.callId));
    for (const event of events) {
      if (event.parentEventId !== null) {
        expect(byId.get(event.parentEventId)?.callId).toBe(event.callId);
      }
      const launchedBy = event.subagent?.launchedByCallId;
      if (launchedBy) expect(callIds).toContain(launchedBy);
    }
  });

  it("is one session, named after the fixture, in an invented repository", () => {
    for (const event of events) {
      expect(event.sessionId).toBe(name);
      expect(event.repository.path).toStartWith("/work/");
    }
  });

  it("is in the order it was received, with a rising sequence in each transcript", () => {
    const received = events.map((event) => event.receivedAt);
    expect(received).toEqual(received.toSorted());
    for (const own of Map.groupBy(events, (event) => event.subagent?.id).values()) {
      const sequence = own.map((event) => event.sequence);
      expect(sequence).toEqual([...new Set(sequence)].toSorted((a, b) => a - b));
    }
  });
});

/**
 * Later rules are tested on these sessions, so each problem must appear in its own fixture and in no
 * other. These are simple checks of the data, not the rules themselves.
 */
describe("scenarios", () => {
  const having = (check: (events: readonly AgentEvent[]) => boolean) =>
    sessions.filter(([, events]) => check(events)).map(([name]) => name);

  const hasType = (...types: AgentEvent["type"][]) =>
    having((events) => events.some((event) => types.includes(event.type)));

  /** The most times one key occurs without a file change in between. */
  function mostRepeats(
    events: readonly AgentEvent[],
    key: (event: AgentEvent) => string | undefined,
  ): number {
    let counts = new Map<string, number>();
    let most = 0;
    for (const event of events) {
      if (event.type === "file.changed") counts = new Map();
      const value = key(event);
      if (value === undefined) continue;
      const count = (counts.get(value) ?? 0) + 1;
      counts.set(value, count);
      most = Math.max(most, count);
    }
    return most;
  }

  it("fails calls only where a failure is part of the scenario", () => {
    expect(hasType("tool.call.failed")).toEqual([
      "repeated-failing-command",
      "interrupted-session",
      "legitimate-retry",
      "hooks-and-retries",
      "long-text",
    ]);
  });

  it("repeats a failing command without a change in one fixture", () => {
    const repeated = having((events) => {
      const commands = new Map<string, string>();
      for (const event of events) {
        if (event.type === "command.started") commands.set(event.callId, event.payload.command);
      }
      return (
        mostRepeats(events, (event) =>
          event.type === "command.failed" ? commands.get(event.callId) : undefined,
        ) >= 2
      );
    });
    expect(repeated).toEqual(["repeated-failing-command"]);
  });

  it("repeats a call within one agent only in the two loops", () => {
    const repeated = having(
      (events) =>
        mostRepeats(events, (event) =>
          event.type === "tool.call.started"
            ? JSON.stringify([event.subagent?.id, event.payload.tool, event.payload.input])
            : undefined,
        ) >= 3,
    );
    expect(repeated).toEqual(["repeated-failing-command", "repeated-tool-call"]);
  });

  it("has an unexplained pause in one fixture", () => {
    const paused = having((events) =>
      events.some((event, index) => {
        const previous = events[index - 1];
        if (!previous || event.type === "prompt.submitted" || event.type === "approval.granted") {
          return false;
        }
        return Date.parse(event.receivedAt) - Date.parse(previous.receivedAt) > 60_000;
      }),
    );
    expect(paused).toEqual(["long-pause"]);
  });

  it("has a stated and an inferred interruption in one fixture", () => {
    expect(hasType("session.interrupted")).toEqual(["interrupted-session"]);
    const interruptions = fixtures["interrupted-session"].filter(
      (event) => event.type === "session.interrupted",
    );
    expect(interruptions.map((event) => event.inferred)).toEqual([true, false]);
  });

  it("has capture gaps in one fixture", () => {
    expect(hasType("collector.warning", "unmapped")).toEqual(["partial-capture"]);
  });

  it("has hooks, retried requests, a goal and an automatic prompt in one fixture", () => {
    const types = ["hook.failed", "hook.blocked", "model.request.failed", "goal.updated"] as const;
    for (const type of types) expect(hasType(type)).toEqual(["hooks-and-retries"]);
    const automatic = having((events) =>
      events.some(({ type, actor }) => type === "prompt.submitted" && actor === "system"),
    );
    expect(automatic).toEqual(["hooks-and-retries"]);
  });

  it("runs calls from two subagents at the same time", () => {
    const calls = fixtures["parallel-calls"].filter((event) => event.subagent && event.callId);
    expect(calls.map((event) => [event.subagent?.id, event.type])).toEqual([
      ["parallel-calls-agent-1", "tool.call.started"],
      ["parallel-calls-agent-2", "tool.call.started"],
      ["parallel-calls-agent-2", "tool.call.completed"],
      ["parallel-calls-agent-1", "tool.call.completed"],
    ]);
  });
});
