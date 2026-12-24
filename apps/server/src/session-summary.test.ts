import { describe, expect, it } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type FixtureName, fixtures } from "@loopwatch/fixtures";
import {
  type AgentEvent,
  type AgentEventOf,
  type AgentEventType,
  eventId,
} from "@loopwatch/shared";
import { openEventStore } from "./event-store.ts";
import { readIdleAfterMs } from "./idle-after.ts";
import { type SummaryOptions, summarizeSession } from "./session-summary.ts";

const START = Date.parse("2026-01-01T12:00:00.000Z");
const at = (seconds: number) => new Date(START + seconds * 1000).toISOString();

/** Long after every session here, so they are idle unless a test says otherwise. */
const LATER = Date.parse("2027-01-01T00:00:00.000Z");

function summarize(events: readonly AgentEvent[], options: SummaryOptions = {}) {
  return summarizeSession("s", events, { now: LATER, ...options });
}
const summarizeFixture = (name: FixtureName) => summarize(fixtures[name]);

type Overrides = Partial<
  Pick<AgentEvent, "actor" | "inferred" | "copiedByFork"> & { callId: string }
>;

let sequence = 0;
/** An invented event, `seconds` after the start. Events are in the order they are made. */
function event<T extends AgentEventType>(
  seconds: number | null,
  type: T,
  payload: AgentEventOf<T>["payload"],
  overrides: Overrides = {},
): AgentEvent {
  sequence++;
  return {
    id: eventId("s", { uuid: `record-${sequence}` }, type),
    schemaVersion: 1,
    sessionId: "s",
    repository: { path: "/work/example", branch: "main" },
    source: { name: "claude-code", version: null },
    subagent: null,
    sequence,
    occurredAt: seconds === null ? null : at(seconds),
    receivedAt: at(seconds ?? 0),
    actor: "system",
    inferred: false,
    copiedByFork: false,
    raw: null,
    callId: null,
    parentEventId: null,
    type,
    payload,
    ...overrides,
  } as AgentEvent;
}

const prompt = (seconds: number, text = "Do it") =>
  event(seconds, "prompt.submitted", { text }, { actor: "user" });
const reply = (seconds: number, error: string | null = null) =>
  event(seconds, "assistant.message", { text: "All done!", modelResponse: null, error });

let calls = 0;
type Result = "completed" | "error" | "refused" | "interrupted" | null;

/** The events of one command. It runs from `from` to `to`, after any wait. */
function command(
  text: string,
  result: Result,
  [from, to]: [number, number],
  { test = false, waitMs = null as number | null, overrides = {} as Overrides } = {},
): AgentEvent[] {
  calls++;
  const callId = `call-${calls}`;
  const of = { callId, ...overrides };
  const events = [
    event(from, "tool.call.started", { tool: "Bash", input: {}, modelResponse: null }, of),
    event(from, "command.started", { command: text, cwd: null }, of),
  ];
  if (test) events.push(event(from, "test.started", {}, of));
  if (result === null) return events;

  const timing = { durationMs: (to - from) * 1000 - (waitMs ?? 0), approvalWaitMs: waitMs };
  if (result === "completed") {
    events.push(event(to, "tool.call.completed", { output: "", ...timing }, of));
    events.push(event(to, "command.completed", { output: "", durationMs: null }, of));
    if (test) events.push(event(to, "test.completed", {}, of));
  } else {
    const failure = { reason: result, output: "" };
    events.push(event(to, "tool.call.failed", { ...failure, ...timing }, of));
    events.push(event(to, "command.failed", { ...failure, exitCode: 1, durationMs: null }, of));
    if (test) events.push(event(to, "test.failed", {}, of));
  }
  return events;
}

const change = (seconds: number) =>
  event(
    seconds,
    "file.changed",
    { path: "/work/example/a.ts", operation: "modified", diff: null },
    { callId: "edit" },
  );

describe("status", () => {
  const events = [prompt(0), reply(60)];
  const after = (seconds: number) => START + (60 + seconds) * 1000;

  it("is active until the session was quiet for ten minutes", () => {
    expect(summarize(events, { now: after(599) }).status).toBe("active");
    expect(summarize(events, { now: after(600) }).status).toBe("idle");
  });

  it("uses the configured quiet period", () => {
    expect(summarize(events, { now: after(30), idleAfterMs: 30_000 }).status).toBe("idle");
  });

  it("reads the quiet period in minutes, and rejects what is not one", () => {
    expect(readIdleAfterMs()).toBe(600_000);
    expect(readIdleAfterMs("0.5")).toBe(30_000);
    for (const invalid of ["", "0", "-1", "soon"]) {
      expect(() => readIdleAfterMs(invalid)).toThrow("LOOPWATCH_IDLE_MINUTES");
    }
  });

  it("is active again after a resume", () => {
    const resumed = [...events, event(86_400, "session.resumed", {}), prompt(86_400)];
    const now = START + 86_401_000;
    expect(summarize(events, { now }).status).toBe("idle");
    expect(summarize(resumed, { now })).toMatchObject({ status: "active", startedAt: at(0) });
  });

  it("goes by when events happened, not when they were read", () => {
    const readNow = events.map((stored) => ({ ...stored, receivedAt: at(9_000) }));
    expect(summarize(readNow, { now: START + 9_000_000 }).status).toBe("idle");
  });
});

describe("outcome of the sample sessions", () => {
  it.each<[FixtureName, string, string]>([
    ["clean-run", "changed", "2 files changed, +2 −2 · not tested since"],
    ["repeated-failing-command", "failed", "Failed on bun run build · 5 steps"],
    ["repeated-tool-call", "answered", "Answered · 5 steps"],
    ["long-pause", "changed", "1 file changed, +1 −1 · no tests run"],
    ["interrupted-session", "interrupted", "Interrupted during a command · 1 step"],
    ["partial-capture", "incomplete", "Part of this session is missing · 5 steps"],
    ["legitimate-retry", "tested", "Last tests had no failure · 1 file changed, +2 −2"],
    ["parallel-calls", "answered", "Answered · 8 steps"],
    ["running-session", "changed", "1 file changed, +1 −1 · tests did not finish"],
  ])("%s is %s: %s", (name, outcome, text) => {
    const { outcomeReason, outcomeDetail, ...summary } = summarizeFixture(name);
    expect(summary.outcome).toBe(outcome as typeof summary.outcome);
    expect(`${outcomeReason} · ${outcomeDetail}`).toBe(text);
  });
});

describe("outcome", () => {
  /** Such as "tested: Last tests had no failure · 1 step". */
  const outcomeOf = (events: AgentEvent[], options?: SummaryOptions) => {
    const { outcome, outcomeReason, outcomeDetail } = summarize(events, options);
    return `${outcome}: ${[outcomeReason, outcomeDetail].filter(Boolean).join(" · ")}`;
  };
  const active = { now: START + 60_000 };
  const test = { test: true };
  const passed = (from: number) => command("npm test", "completed", [from, from + 1], test);
  const failed = (from: number) => command("npm test", "error", [from, from + 1], test);

  describe("while active", () => {
    it("names the running command, and forgets it when idle", () => {
      const events = [prompt(0), ...command("npm test", null, [1, 1], test)];
      expect(outcomeOf(events, active)).toBe("working: Running npm test · 1 step");
      expect(outcomeOf(events)).toBe("ran-commands: Ran 1 command · tests did not finish");
    });

    it("names a running tool with its input", () => {
      const input = { file_path: "/work/example/src/a.ts" };
      const read = event(
        1,
        "tool.call.started",
        { tool: "Read", input, modelResponse: null },
        { callId: "read" },
      );
      expect(outcomeOf([prompt(0), read], active)).toBe("working: Running Read src/a.ts · 1 step");
    });

    it("is working while a reply is due, and ready after it", () => {
      const events = [prompt(0), ...command("ls", "completed", [1, 2])];
      expect(outcomeOf([prompt(0)], active)).toBe("working: Working on a reply");
      expect(outcomeOf(events, active)).toBe("working: Working on a reply · 1 step");
      expect(outcomeOf([...events, reply(3)], active)).toBe("ready: Replied · 1 step");
      expect(outcomeOf([event(0, "session.started", {})], active)).toBe(
        "ready: Nothing recorded yet",
      );
    });

    it("does not call a command running when a later prompt shows its result was lost", () => {
      const events = [prompt(0), ...command("npm run lint", null, [1, 1]), prompt(5)];
      expect(outcomeOf(events, active)).toBe("working: Working on a reply · 1 step");
    });

    it("does not call a tool running when only a file change of it was captured", () => {
      expect(outcomeOf([prompt(0), change(1), reply(2)], active)).toBe(
        "ready: Replied · 1 file changed",
      );
    });

    it("shows an interruption and a failed model request at once", () => {
      const interrupted = event(1, "session.interrupted", {});
      expect(outcomeOf([prompt(0), interrupted], active)).toStartWith("interrupted: ");
      const events = [prompt(0), reply(1, "overloaded")];
      expect(outcomeOf(events, active)).toBe("failed: The last model request failed");
      expect(outcomeOf([...events, prompt(2), reply(3)], active)).toBe("ready: Replied");
    });
  });

  it("is failed after a failed command only once the session is idle", () => {
    const events = [prompt(0), ...failed(1), reply(3)];
    expect(outcomeOf(events, active)).toBe("ready: Replied · 1 step");
    expect(outcomeOf(events)).toBe("failed: Failed on npm test · 1 step");
  });

  it("stays failed when another command succeeds after the failed tests", () => {
    const events = [prompt(0), ...failed(1), ...command("git status", "completed", [3, 4])];
    expect(outcomeOf(events)).toBe("failed: Failed on npm test · 2 steps");
  });

  it("is failed when a command fails after the tests passed", () => {
    const events = [prompt(0), ...passed(1), ...command("git push", "error", [3, 4])];
    expect(outcomeOf(events)).toBe("failed: Failed on git push · 2 steps");
  });

  it("is tested only when nothing changed since the tests started", () => {
    expect(outcomeOf([prompt(0), change(1), ...passed(2)])).toBe(
      "tested: Last tests had no failure · 1 file changed",
    );
    expect(outcomeOf([prompt(0), ...passed(1), change(3)])).toBe(
      "changed: 1 file changed · not tested since",
    );
    const [started, ...finished] = passed(1);
    if (!started) throw new Error("Expected a call");
    expect(outcomeOf([prompt(0), started, change(1), ...finished])).toBe(
      "changed: 1 file changed · not tested since",
    );
  });

  it("is not tested when a later test run did not finish", () => {
    const stopped = command("npm test", "interrupted", [3, 4], test);
    const events = [prompt(0), change(0), ...passed(1), ...stopped, prompt(5), reply(6)];
    expect(outcomeOf(events)).toBe("changed: 1 file changed · tests did not finish");
  });

  it("is changed when a file changed after the failure", () => {
    expect(outcomeOf([prompt(0), ...failed(1), change(3), reply(4)])).toBe(
      "changed: 1 file changed · last tests failed",
    );
    expect(outcomeOf([prompt(0), change(1), change(2), reply(3)])).toBe(
      "changed: 1 file changed · no tests run",
    );
  });

  it("tells running commands from only answering", () => {
    const ls = command("ls", "completed", [1, 2]);
    const refused = command("rm -r dist", "refused", [1, 2]);
    expect(outcomeOf([prompt(0), ...ls, reply(3)])).toBe("ran-commands: Ran 1 command");
    expect(outcomeOf([prompt(0), ...ls, ...refused, reply(3)])).toBe(
      "ran-commands: Ran 1 command · 2 steps",
    );
    expect(outcomeOf([prompt(0), ...refused, reply(3)])).toBe("answered: Answered · 1 step");
    expect(outcomeOf([prompt(0), reply(3)])).toBe("answered: Answered");
  });

  it("is incomplete without any reply", () => {
    expect(outcomeOf([prompt(0)])).toBe("incomplete: No reply was recorded");
  });

  it("is incomplete rather than tested when a line is missing", () => {
    const warning = event(3, "collector.warning", { code: "unreadable-line", message: "Bad" });
    expect(outcomeOf([prompt(0), ...passed(1), warning])).toBe(
      "incomplete: Part of this session is missing · 1 step",
    );
  });

  it("says what was interrupted", () => {
    const interrupted = event(9, "session.interrupted", {});
    expect(outcomeOf([prompt(0), reply(1), interrupted])).toBe(
      "interrupted: Interrupted during a reply",
    );
    const unfinished = command("npm test", null, [1, 1]);
    expect(outcomeOf([prompt(0), ...unfinished, interrupted])).toBe(
      "interrupted: Interrupted during a command · 1 step",
    );
    const finished = command("npm test", "completed", [1, 2]);
    expect(outcomeOf([prompt(0), ...finished, interrupted])).toBe(
      "interrupted: Interrupted during a reply · 1 step",
    );
  });

  it("says when an interruption is only inferred", () => {
    const events = [prompt(0), event(null, "session.interrupted", {}, { inferred: true })];
    expect(outcomeOf(events)).toBe("interrupted: May have been interrupted");
  });

  it("is no longer interrupted when the user goes on", () => {
    const events = [prompt(0), event(1, "session.interrupted", {}), prompt(2), reply(3)];
    expect(outcomeOf(events)).toBe("answered: Answered");
  });

  it("puts a long command on one short line", () => {
    const script = `cd app &&\n  ${"echo hello && ".repeat(20)}false`;
    const { outcomeReason } = summarize([prompt(0), ...command(script, "error", [1, 2])]);
    expect(outcomeReason).toStartWith("Failed on cd app && echo hello && ");
    expect(outcomeReason).toEndWith("…");
    expect(outcomeReason).toHaveLength("Failed on ".length + 80);
  });
});

describe("prompt, failed steps and waiting time", () => {
  it("has no first prompt when none was captured", () => {
    const summary = summarize([reply(0)]);
    expect(summary.firstPrompt).toBeNull();
    expect(summary.outcomeReason).toBe("Part of this session is missing");
  });

  it("gives the first of several prompts", () => {
    expect(summarizeFixture("clean-run").firstPrompt).toBe(
      "Let customers filter the book list by language.",
    );
  });

  it("is named by the user's own words, also when they were relayed", () => {
    const relayed = (seconds: number, actor: "user" | "assistant", text: string) =>
      event(seconds, "message.relayed", { text }, { actor });
    const note = relayed(0, "assistant", "Start with the tests.");
    expect(summarize([note, relayed(1, "user", "Fix it")]).firstPrompt).toBe("Fix it");
    expect(summarize([note, prompt(1, "Fix it")]).firstPrompt).toBe("Fix it");

    const onlyNote = summarize([note, reply(1)]);
    expect(onlyNote.firstPrompt).toBe("Start with the tests.");
    expect(onlyNote.outcome).toBe("answered");
  });

  it("names a first prompt without text by what was attached", () => {
    const image = event(0, "prompt.submitted", { text: "", attachments: ["image"] });
    expect(summarize([image]).firstPrompt).toBe("1 image");
  });

  it("counts a failed test as one failed step", () => {
    const events = [prompt(0), ...command("npm test", "error", [1, 2], { test: true })];
    expect(events.filter(({ type }) => type.endsWith(".failed"))).toHaveLength(3);
    expect(summarize(events).failedSteps).toBe(1);
  });

  it("does not count refused and interrupted calls", () => {
    const refused = command("rm -r dist", "refused", [1, 2]);
    const interrupted = command("npm test", "interrupted", [3, 4]);
    expect(summarize([prompt(0), ...refused, ...interrupted]).failedSteps).toBe(0);
  });

  it("adds up the waits, and tells no wait from an unknown one", () => {
    expect(summarizeFixture("clean-run").waitingMs).toBe(8 * 60 * 1000);
    expect(summarizeFixture("long-pause").waitingMs).toBeNull();
    const instant = command("ls", "completed", [1, 2], { waitMs: 0 });
    expect(summarize([prompt(0), ...instant]).waitingMs).toBe(0);
  });
});

describe("run strip", () => {
  it("has a wait, then the step it was for", () => {
    const events = [
      prompt(0),
      ...command("npm install", "completed", [10, 40], { waitMs: 20_000 }),
      ...command("npm test", "error", [50, 60]),
    ];
    expect(summarize(events)).toMatchObject({
      durationMs: 60_000,
      segments: [
        { startMs: 10_000, durationMs: 20_000, kind: "waited" },
        { startMs: 30_000, durationMs: 10_000, kind: "step" },
        { startMs: 50_000, durationMs: 10_000, kind: "failed" },
      ],
    });
  });

  it("leaves the time a call queued empty, before its wait", () => {
    const result = { output: "", durationMs: 1000, approvalWaitMs: 7000 };
    const events = [
      prompt(0),
      event(
        0,
        "tool.call.started",
        { tool: "Bash", input: {}, modelResponse: null },
        { callId: "queued" },
      ),
      event(26, "tool.call.completed", result, { callId: "queued" }),
    ];
    expect(summarize(events)).toMatchObject({
      waitingMs: 7000,
      segments: [
        { startMs: 18_000, durationMs: 7000, kind: "waited" },
        { startMs: 25_000, durationMs: 1000, kind: "step" },
      ],
    });
  });

  it("draws a running command up to the last event", () => {
    const events = [
      prompt(0),
      ...command("npm run lint", null, [10, 10]),
      ...command("npm test", "completed", [10, 50]),
    ];
    // Both start together, so they show as one step.
    expect(summarize(events, { now: START + 60_000 }).segments).toEqual([
      { startMs: 10_000, durationMs: 40_000, kind: "step" },
    ]);
  });

  it("stays within the session when a call's request was lost", () => {
    const result = { output: "", durationMs: 90_000, approvalWaitMs: null };
    const events = [prompt(0), event(5, "tool.call.completed", result, { callId: "lost" })];
    expect(summarize(events).segments).toEqual([{ startMs: 0, durationMs: 5000, kind: "step" }]);
  });

  it("stays small for a long session, and still shows a single failure and wait", () => {
    const events = [prompt(0)];
    for (let n = 0; n < 5000; n++) {
      const result = n === 2500 ? "error" : "completed";
      const waitMs = n === 4000 ? 100 : null;
      events.push(...command("ls", result, [n * 2, n * 2 + 1], { waitMs }));
    }
    const { segments } = summarize(events);
    expect(segments.filter(({ kind }) => kind === "failed")).toEqual([
      { startMs: 5_000_000, durationMs: 1000, kind: "failed" },
    ]);
    expect(segments.filter(({ kind }) => kind === "waited")).toEqual([
      { startMs: 8_000_000, durationMs: 100, kind: "waited" },
    ]);
    expect(segments.length).toBeLessThan(10);
  });

  it("has a limit even when every call is far enough apart to show", () => {
    const events = [prompt(0)];
    for (let n = 0; n < 2000; n++) {
      const kind = n % 2 === 0 ? "error" : "completed";
      events.push(...command("ls", kind, [n * 100, n * 100 + 1], { waitMs: 500 }));
    }
    expect(summarize(events).segments.length).toBeLessThanOrEqual(3 * 201);
  });
});

describe("forks", () => {
  const copied = { copiedByFork: true };
  const parent = [
    event(0, "prompt.submitted", { text: "Parent" }, copied),
    ...command("npm test", "error", [1, 2], { overrides: copied }),
  ];

  it("leave out what they repeat from their parent", () => {
    const fork = [
      ...parent,
      event(100, "session.forked", { parentSessionId: "p" }),
      prompt(100, "Fork"),
      reply(110),
    ];
    expect(summarize(fork)).toMatchObject({
      startedAt: at(100),
      durationMs: 10_000,
      firstPrompt: "Fork",
      failedSteps: 0,
      outcome: "answered",
    });
  });

  it("show what they repeat while they have nothing else", () => {
    expect(summarize(parent)).toMatchObject({ firstPrompt: "Parent", failedSteps: 1 });
  });
});

describe("rebuilding", () => {
  it.each(Object.keys(fixtures) as FixtureName[])(
    "gives the same summary for %s from SQLite and in any order",
    (name) => {
      const expected = summarizeFixture(name);
      expect(summarize(fixtures[name].toReversed())).toEqual(expected);

      const folder = mkdtempSync(join(tmpdir(), "loopwatch-"));
      const store = openEventStore(folder);
      try {
        store.append({ lines: [], events: [...fixtures[name]] });
        expect(summarize(store.eventsOf(name).map((stored) => stored.event))).toEqual(expected);
      } finally {
        store.close();
        rmSync(folder, { recursive: true });
      }
    },
  );
});

it("knows nothing about time when no event has one", () => {
  expect(summarize([event(null, "prompt.submitted", { text: "Hi" })])).toMatchObject({
    status: "idle",
    startedAt: null,
    durationMs: null,
    segments: [],
  });
});
