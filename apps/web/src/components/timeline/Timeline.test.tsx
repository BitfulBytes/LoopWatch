import { afterEach, beforeEach, describe, expect, it, vi } from "bun:test";
import { fixtures } from "@loopwatch/fixtures";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { ROW_TYPES } from "./row-type.ts";
import type { EventOf, EventType, SessionEvent } from "./rows.ts";
import { Timeline } from "./Timeline.tsx";

// A fork's row asks for the name of its parent.
beforeEach(() => {
  vi.stubGlobal("fetch", () => new Promise(() => {}));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function show(events: readonly SessionEvent[]) {
  render(<Timeline events={events.map((event, index) => ({ position: index + 1, event }))} />);
}

const rows = () => within(screen.getByRole("list", { name: "Timeline" })).getAllByRole("listitem");
/** The type and text of each row, without its time. */
const texts = () =>
  rows().map((row) =>
    [...row.children]
      .slice(1)
      .map((cell) => cell.textContent)
      .filter(Boolean)
      .join(" | "),
  );

let sequence = 0;
/** An invented event, `seconds` after the start. Events are in the order they are made. */
function event<T extends EventType>(
  seconds: number | null,
  type: T,
  payload: EventOf<T>["payload"],
  overrides: Partial<Pick<SessionEvent, "inferred" | "copiedByFork"> & { callId: string }> = {},
): SessionEvent {
  sequence++;
  return {
    ...fixtures["clean-run"][0],
    id: `s:record-${sequence}:${type}`,
    sequence,
    occurredAt:
      seconds === null ? null : new Date(Date.UTC(2026, 0, 1, 12, 0, seconds)).toISOString(),
    actor: type === "prompt.submitted" ? "user" : "system",
    callId: null,
    type,
    payload,
    ...overrides,
  } as SessionEvent;
}

type Failure = EventOf<"tool.call.failed">["payload"];
type DecidedBy = EventOf<"approval.granted">["payload"]["decidedBy"];

const call = { callId: "call" };
const push = () => [
  event(0, "tool.call.started", { tool: "Bash", input: {}, modelResponse: null }, call),
  event(0, "command.started", { command: "git push", cwd: null }, call),
];
const granted = (decidedBy: DecidedBy) => event(42, "approval.granted", { decidedBy }, call);
const completed = (approvalWaitMs: number | null) =>
  event(45, "tool.call.completed", { output: "", durationMs: 3000, approvalWaitMs }, call);
const failed = (failure: Partial<Failure>) =>
  event(
    45,
    "tool.call.failed",
    { reason: "error", output: "", durationMs: null, approvalWaitMs: null, ...failure },
    call,
  );

describe("fixtures", () => {
  it.each(Object.entries(fixtures))(
    "shows every event of %s once, except what a fork repeats",
    (_name, events) => {
      show(events);
      const own = events.filter(({ copiedByFork }) => !copiedByFork);
      const steps = new Set(own.flatMap(({ callId }) => callId ?? []));
      // Failures that repeat share a row. The tests below cover those.
      const isRepeat = (event: SessionEvent, previous?: SessionEvent) =>
        (event.type === "model.request.failed" || event.type === "hook.failed") &&
        previous?.type === event.type;
      const standalone = own
        .filter(({ callId }) => callId === null)
        .filter((event, index, all) => !isRepeat(event, all[index - 1]));
      expect(rows()).toHaveLength(steps.size + standalone.length);
    },
  );

  it("gives one row to a call, named by the most specific thing known about it", () => {
    show(fixtures["clean-run"]);
    expect(texts().slice(0, 6)).toEqual([
      "Session | Session started",
      "Prompt | Let customers filter the book list by language.",
      "Message | I'll look at how the list is filtered today.",
      "Tool | Read src/books.ts | 0.3s",
      expect.stringMatching(/^File \| src\/.* \| \+1 −1 \| 0.2s$/),
      "Test | bun test | No failure reported | 3s",
    ]);
    expect(texts()).toContain(
      "Command | bun add example-language-codes | You approvedWaited 8m 00s for you, then ran for 2s | 8m 02s",
    );
  });

  it("marks only failures as failed", () => {
    show(fixtures["repeated-failing-command"]);
    const failedRows = rows().filter((row) => row.className.includes("bg-failed-muted"));
    expect(failedRows).toHaveLength(4);
    expect(failedRows[0]?.textContent).toContain("Exit 1src/orders.ts:21:24: error: Could not");
    expect(screen.getByText("4 of 5 steps failed")).toBeDefined();
  });

  it("shows what is missing from a partial capture", () => {
    show(fixtures["partial-capture"]);
    const shown = texts();
    expect(shown).toContain(
      "Collector | One transcript line could not be read | IncompleteSomething may be missing here",
    );
    expect(shown).toContain(
      "Unmapped | example-new-record | Not understoodRecord type not known to LoopWatch yet",
    );
    expect(shown).toContain("Tool | Unknown tool | The request was not recorded");
    expect(shown).toContain("Command | bun run export --format html | No result yet");
    expect(shown).toContain("Tool | SubagentRead src/print.css | 0.3s");
  });

  it("names a subagent by its task", () => {
    show(fixtures["parallel-calls"]);
    expect(texts()).toContain(
      "Tool | Subagent: Check the scaling tests" + 'Grep "servings" | 0.3s',
    );
  });

  it("says who wrote a relayed message", () => {
    show(fixtures["relayed-request"]);
    const shown = texts();
    expect(shown).toContain(
      "Relayed | Keep the ingredients on the first page. | You wrote this in the project conversation",
    );
    expect(shown).toContain(
      "Relayed | The recipe card is merged, so you can use its new class names. | " +
        "Another agent wrote this in the project conversation",
    );
    expect(shown).toContain("Prompt | Also leave out the comments.");
  });

  it("does not state an inferred interruption as a fact", () => {
    show(fixtures["interrupted-session"]);
    expect(texts()).toContain(
      "Session | May have been interrupted | InferredThe prompt has no reply",
    );
    expect(texts()).toContain("Session | You interrupted the session");
    expect(texts()).toContain(
      "Command | bun run seed --reset | InterruptedStopped before it finished | 9s",
    );
  });
});

describe("rows", () => {
  it("shows an event type that is not in the schema", () => {
    const unknown = { ...event(0, "unmapped", { recordType: null }), type: "from.the.future" };
    show([unknown as unknown as SessionEvent]);
    expect(texts()).toEqual([
      "Unmapped | from.the.future | Not understoodEvent type not known to LoopWatch yet",
    ]);
  });

  it("says how much compacting removed, as far as that is known", () => {
    const compacted = {
      removed: "conversation",
      trigger: "auto",
      tokensBefore: 160_000,
      tokensAfter: 9000,
      durationMs: 42_000,
    } as const;
    show([
      event(0, "context.compacted", compacted),
      event(1, "context.compacted", { ...compacted, tokensAfter: null, durationMs: null }),
      event(2, "context.compacted", { ...compacted, removed: "tool-output", trigger: null }),
    ]);
    expect(texts()).toEqual([
      "Context | Conversation replaced by a summary | Automatic160k tokens before, 9k after\nTook 42s",
      "Context | Conversation replaced by a summary | Automatic160k tokens before",
      "Context | Old tool output removed | 160k tokens before, 9k after\nTook 42s",
    ]);
  });

  it("says why the model changed, and whether it was for one reply", () => {
    const changed = {
      from: "model-a",
      to: "model-b",
      reason: "refusal",
      refusalCategory: "example",
      onlyThisReply: false,
      message: "Long explanation",
    } as const;
    show([
      event(0, "model.changed", changed),
      event(1, "model.changed", { ...changed, refusalCategory: null, onlyThisReply: true }),
      event(2, "model.changed", { ...changed, reason: "consent", message: "Needs credits" }),
    ]);
    expect(texts()).toEqual([
      "Model | Switched to model-b | model-a refused the request (example)",
      "Model | One reply came from model-b | model-a refused the request",
      "Model | Switched to model-b | Needs credits",
    ]);
  });

  it("shows what Claude Code told the user", () => {
    show([
      event(0, "agent.notice", { level: "warning", text: "Unknown command: /tidy" }),
      event(1, "agent.notice", { level: "notice", text: "Session resumed" }),
      event(2, "subagents.stopped", {}),
    ]);
    expect(texts()).toEqual([
      "Notice | Unknown command: /tidy | Warning",
      "Notice | Session resumed",
      "Notice | Running subagents were stopped",
    ]);
  });

  it("shows a name, which does not hide the branch", () => {
    show([
      event(0, "session.started", {}),
      {
        ...event(null, "session.named", { name: "Clock" }),
        repository: { path: "/w", branch: null },
      },
      { ...event(null, "session.named", { name: null }), repository: { path: "/w", branch: null } },
    ]);
    expect(texts()).toEqual([
      "Session | Session started",
      "Session | Session named “Clock”",
      "Session | The session’s name was removed",
    ]);
    expect(screen.getByText("Claude Code on main")).toBeDefined();
  });

  it("sorts by time, whatever order events arrive in", () => {
    const early = event(1, "prompt.submitted", { text: "First" });
    const late = event(2, "prompt.submitted", { text: "Second" });
    show([late, early]);
    expect(texts()).toEqual(["Prompt | First", "Prompt | Second"]);
    expect(rows()[0]?.querySelector("time")?.textContent).toMatch(/^\d\d:00:01$/);
  });

  it("shows no time when none is known", () => {
    show([event(null, "session.started", {})]);
    expect(rows()[0]?.querySelector("time")).toBeNull();
  });

  it("shows who allowed a call only when that was the user", () => {
    show([...push(), granted("user"), completed(42_000)]);
    expect(texts()).toEqual([
      "Command | git push | You approvedWaited 42s for you, then ran for 3s | 45s",
    ]);
    cleanup();
    show([...push(), granted("policy"), completed(null)]);
    expect(texts()).toEqual(["Command | git push | 3s"]);
  });

  it("tells who refused a call, and does not call that a failure", () => {
    const refused = failed({ reason: "refused", approvalWaitMs: 9000 });
    show([...push(), event(9, "approval.denied", { decidedBy: "user" }, call), refused]);
    expect(texts()).toEqual(["Command | git push | You refusedWaited 9s for you, never ran | 9s"]);
    expect(screen.getByText("1 step")).toBeDefined();
    cleanup();

    const byRule = failed({ reason: "refused" });
    show([...push(), event(0, "approval.denied", { decidedBy: "policy" }, call), byRule]);
    expect(texts()).toEqual([
      "Command | git push | RefusedRefused by a rule, mode or hookNever ran",
    ]);
  });

  it("says when a result was lost", () => {
    show([...push(), event(60, "prompt.submitted", { text: "Next" })]);
    expect(texts()[0]).toBe("Command | git push | No resultIts result was not recorded");
  });

  it("shows content as text, never as HTML", () => {
    show([event(0, "prompt.submitted", { text: "<img src=x>" })]);
    expect(texts()).toEqual(["Prompt | <img src=x>"]);
    expect(document.querySelector("img")).toBeNull();
  });

  it("shows hooks, retries, goals and automatic prompts", () => {
    show(fixtures["hooks-and-retries"]);
    expect(texts()).toEqual([
      "Session | Session started",
      "Hook | 2 SessionStart hooks timed out | Timed out",
      "Goal | Goal set: The order page shows a total",
      "Prompt | Show the total on the order page.",
      "Model | The model request failed 3 times | Retried529 OverloadedConnection dropped (ECONNRESET)",
      "Message | I'll add the total below the list of books.",
      "Command | cat .env | RefusedNever ranA PreToolUse hook blocked this: Reading .env would expose secrets",
      "File | src/orders.ts | +1 −1A PostToolUse hook failed: /bin/sh: example-lint: command not found | 0.3s",
      "Message | The order page now shows the total.",
      "Goal | Goal not reached yet | The tests have not been run since the last change.",
      "Hook | A Stop hook kept the agent from stopping | BlockedRun the tests before you stop.",
      "Test | bun test src/orders.test.ts | No failure reported2 PreToolUse hooks were cancelled | 2s",
      "Message | All 4 tests pass.",
      "Goal | Goal reached | The page shows the total, and its tests pass.",
      "Prompt | /loop check if the build is still green | AutomaticNobody typed this",
      "Message | The build is still green.",
    ]);
  });

  it("starts a new row when another request fails, or other hooks do", () => {
    const retry = (attempt: number) =>
      event(attempt, "model.request.failed", {
        message: null,
        status: 529,
        code: null,
        attempt,
        maxAttempts: 10,
      });
    const hook = (hookEvent: string, reason: "error" | "cancelled") =>
      event(3, "hook.failed", {
        hookEvent,
        command: null,
        reason,
        output: "",
        exitCode: null,
        durationMs: null,
      });
    show([retry(1), retry(2), { ...retry(1), occurredAt: null }]);
    expect(texts()).toEqual([
      "Model | The model request failed 2 times | RetriedHTTP status 529",
      "Model | The model request failed | RetriedHTTP status 529",
    ]);
    cleanup();
    show([hook("Stop", "error"), hook("Stop", "cancelled"), hook("SessionStart", "cancelled")]);
    expect(texts()).toEqual([
      "Hook | A Stop hook failed | Failed",
      "Hook | A Stop hook was cancelled | Cancelled",
      "Hook | A SessionStart hook was cancelled | Cancelled",
    ]);
    fireEvent.click(screen.getByRole("button", { name: /^Failures only/ }));
    expect(texts()).toEqual(["Hook | A Stop hook failed | Failed"]);
  });

  it("says what was attached to a prompt, also when it has no text", () => {
    show([
      event(0, "prompt.submitted", { text: "Like this", attachments: ["image", "image"] }),
      event(1, "prompt.submitted", { text: "", attachments: ["document"] }),
    ]);
    expect(texts()).toEqual(["Prompt | Like this2 images", "Prompt | 1 document"]);
  });

  it("shows a failed model request", () => {
    const payload = { text: "Overloaded", modelResponse: null, error: "overloaded_error" };
    show([event(0, "assistant.message", payload)]);
    expect(texts()).toEqual([
      "Message | The model request failed | Failedoverloaded_errorOverloaded",
    ]);
  });
});

describe("summary", () => {
  it("adds up what the rows show", () => {
    show(fixtures["clean-run"]);
    const summary = screen.getByRole("region", { name: "Summary" });
    expect(summary.textContent).toContain("Waited 8m 00s for you");
    expect(summary.textContent).toContain("2 files changed, +2 −2");
    expect(summary.textContent).toContain("Claude Code on ");
  });

  it("links to every row, and to a wait separately", () => {
    show(fixtures["clean-run"]);
    const links = within(screen.getByRole("navigation", { name: "Run overview" })).getAllByRole(
      "link",
    );
    const ids = rows().map((row) => row.id);
    const targets = links.map((link) => decodeURIComponent(link.getAttribute("href") ?? ""));
    expect(new Set(targets)).toEqual(new Set(ids.map((id) => `#${id}`)));
    expect(
      links.filter((link) => link.getAttribute("aria-label")?.includes("Waited for you 8m 00s")),
    ).toHaveLength(1);
  });

  it("shows an answered question as only a wait", () => {
    const question = { tool: "AskUserQuestion", input: {}, modelResponse: null };
    const answer = { output: "Red", durationMs: null, approvalWaitMs: 14_000 };
    show([
      event(0, "tool.call.started", question, call),
      event(20, "tool.call.completed", answer, call),
    ]);
    // In the summary and on its row.
    expect(screen.getAllByText("Waited 14s for you")).toHaveLength(2);
    const overview = within(screen.getByRole("navigation", { name: "Run overview" }));
    const [wait, ...others] = overview.getAllByRole("link");
    expect(others).toEqual([]);
    expect(wait?.getAttribute("aria-label")).toContain("Waited for you 14s");
  });

  it("starts a fork where it left its parent", () => {
    const copied = { copiedByFork: true };
    show([
      event(0, "prompt.submitted", { text: "Old" }, copied),
      event(1, "unmapped", { recordType: "old" }, copied),
      event(1000, "session.forked", { parentSessionId: "3be702aa-1" }),
      event(1005, "prompt.submitted", { text: "New" }),
    ]);
    expect(screen.getByText("Took 5s")).toBeDefined();
    expect(texts()).toEqual(["Session | Forked from session 3be702aa", "Prompt | New"]);
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("leaves out a call that the parent started, also when its result is not marked", () => {
    const [started, command] = push() as [SessionEvent, SessionEvent];
    show([
      { ...started, copiedByFork: true },
      { ...command, copiedByFork: true },
      completed(null),
      event(60, "prompt.submitted", { text: "New" }),
    ]);
    expect(texts()).toEqual(["Prompt | New"]);
  });

  it("shows what a fork repeats while it has nothing of its own", () => {
    show([event(0, "prompt.submitted", { text: "Old" }, { copiedByFork: true })]);
    expect(texts()).toEqual(["Prompt | Old"]);
  });

  it("takes the branch from the latest event by time, not the last to arrive", () => {
    const on = (branch: string, seconds: number) => {
      const prompt = event(seconds, "prompt.submitted", { text: branch });
      return { ...prompt, repository: { ...prompt.repository, branch } };
    };
    show([on("new-branch", 2), on("old-branch", 1)]);
    expect(screen.getByText("Claude Code on new-branch")).toBeDefined();
  });

  it("shows nothing for a session without events", () => {
    show([]);
    expect(screen.queryByRole("region", { name: "Summary" })).toBeNull();
  });
});

describe("overview", () => {
  const overview = () => within(screen.getByRole("navigation", { name: "Run overview" }));
  const lane = (name: string) => within(overview().getByRole("list", { name }));
  const lanes = () =>
    overview()
      .getAllByRole("list")
      .map((list) => list.getAttribute("aria-label"));
  /** What each segment of a lane says, without its time. */
  const segments = (name: string) =>
    lane(name)
      .getAllByRole("link")
      .map((link) => link.getAttribute("aria-label")?.slice("12:00:00 ".length));
  const bash = (id: string, command: string, from: number, to: number, reason?: "error") => {
    const call = { callId: id };
    const result = { output: "", durationMs: (to - from) * 1000, approvalWaitMs: null };
    return [
      event(from, "tool.call.started", { tool: "Bash", input: {}, modelResponse: null }, call),
      event(from, "command.started", { command, cwd: null }, call),
      reason
        ? event(to, "tool.call.failed", { ...result, reason }, call)
        : event(to, "tool.call.completed", result, call),
    ];
  };

  it("gives each kind of activity in the session its own lane", () => {
    show(fixtures["clean-run"]);
    expect(lanes()).toEqual([
      "Prompts",
      "Messages",
      "Tools",
      "Commands",
      "Files",
      "Tests",
      "Other",
    ]);
    expect(segments("Prompts")[0]).toBe("Prompt: Let customers filter the book list by language.");
    expect(segments("Tests")).toContain("Test: bun test 3s");
    expect(segments("Other")).toEqual(["Session"]);
    cleanup();
    show(fixtures["long-pause"]);
    expect(lanes()).toEqual(["Prompts", "Messages", "Tools", "Files", "Other"]);
  });

  it("puts relayed messages with the prompts", () => {
    show(fixtures["relayed-request"]);
    expect(segments("Prompts")).toContain(
      "Relayed: The recipe card is merged, so you can use its new class names.",
    );
  });

  it("keeps parallel calls apart, with the longer one first when they start together", () => {
    show([...bash("short", "ls", 0, 2), ...bash("long", "sleep 9", 0, 9)]);
    expect(segments("Commands")).toEqual(["Command: sleep 9 9s", "Command: ls 2s"]);
  });

  it("draws overlapping failures above what runs at the same time, each with a cross", () => {
    show([
      ...bash("first", "one", 0, 8, "error"),
      ...bash("second", "two", 4, 12, "error"),
      ...bash("third", "three", 5, 20),
    ]);
    const links = lane("Commands").getAllByRole("link");
    expect(segments("Commands")).toEqual([
      "Command: one 8s, failed",
      "Command: two 8s, failed",
      "Command: three 15s",
    ]);
    expect(links.map((link) => link.querySelector("svg") !== null)).toEqual([true, true, false]);
    expect(links.map((link) => link.classList.contains("z-2"))).toEqual([true, true, false]);
  });

  it("marks failures that are not tool calls, and joins retries", () => {
    show(fixtures["hooks-and-retries"]);
    expect(segments("Other")).toContain("Model: The model request failed");
    expect(segments("Other").filter((text) => text?.startsWith("Model"))).toHaveLength(1);
  });

  it("leaves out what has no time", () => {
    show([
      event(0, "prompt.submitted", { text: "Go" }),
      event(null, "agent.notice", { level: "notice", text: "Hi" }),
      event(5, "assistant.message", { text: "Done", modelResponse: null, error: null }),
    ]);
    expect(lanes()).toEqual(["Prompts", "Messages"]);
  });

  it("shows a tooltip on hover", async () => {
    show(fixtures["clean-run"]);
    const [prompt] = lane("Prompts").getAllByRole("link");
    if (prompt) fireEvent.mouseEnter(prompt);
    if (prompt) fireEvent.mouseMove(prompt);
    const text = prompt?.getAttribute("aria-label") ?? "";
    expect(await screen.findByText(text)).toBeDefined();
  });

  it("keeps its lanes when a filter empties them", () => {
    show(fixtures["clean-run"]);
    const before = lanes();
    fireEvent.click(screen.getByRole("button", { name: /^Prompt / }));
    expect(lanes()).toEqual(before);
    expect(lane("Tests").queryAllByRole("link")).toHaveLength(0);
  });
});

describe("filter", () => {
  /** A filter button, whose name ends in the number of rows it shows. */
  const toggle = (name: string) =>
    screen.getByRole("button", { name: new RegExp(`^${name} \\d+$`) });
  const press = (name: string) => fireEvent.click(toggle(name));
  const isPressed = (name: string) => toggle(name).getAttribute("aria-pressed") === "true";
  const shownTypes = () => new Set(texts().map((text) => text.split(" | ")[0]));
  const overviewLinks = () =>
    within(screen.getByRole("navigation", { name: "Run overview" })).queryAllByRole("link");

  it.each(Object.entries(fixtures))("shows the rows each button of %s counts", (_name, events) => {
    show(events);
    const total = rows().length;
    const types = ROW_TYPES.filter((type) => screen.queryByText(type, { selector: "button" }));
    let counted = 0;
    for (const type of types) {
      press(type);
      expect([...shownTypes()]).toEqual([type]);
      expect(toggle(type).textContent).toBe(`${type} ${rows().length}`);
      counted += rows().length;
      press(type);
    }
    expect(counted).toBe(total);
    expect(rows()).toHaveLength(total);
  });

  it("combines types, and All shows everything again", () => {
    show(fixtures["clean-run"]);
    const total = rows().length;
    expect(isPressed("All")).toBe(true);
    press("Prompt");
    press("Test");
    expect(shownTypes()).toEqual(new Set(["Prompt", "Test"]));
    expect(isPressed("All")).toBe(false);
    press("All");
    expect(rows()).toHaveLength(total);
    expect(isPressed("Prompt")).toBe(false);
  });

  it("shows only failures, also within a type", () => {
    show([
      event(0, "prompt.submitted", { text: "Go" }),
      event(1, "assistant.message", { text: "Fine", modelResponse: null, error: null }),
      event(2, "assistant.message", { text: "", modelResponse: null, error: "overloaded_error" }),
      ...push(),
      failed({}),
    ]);
    press("Failures only");
    expect(texts()).toEqual([
      "Command | git push | Failed",
      "Message | The model request failed | Failedoverloaded_error",
    ]);
    expect(toggle("Prompt").textContent).toBe("Prompt 0");
    press("Message");
    expect(rows()).toHaveLength(1);
    press("Failures only");
    expect(rows()).toHaveLength(2);
  });

  it("does not count refused or interrupted calls as failures", () => {
    show([...push(), failed({ reason: "refused" })]);
    press("Failures only");
    expect(screen.getByText("Nothing matches this filter")).toBeDefined();
    cleanup();
    show([...push(), failed({ reason: "interrupted" })]);
    expect(toggle("Failures only").textContent).toBe("Failures only 0");
  });

  it("only links to rows that are shown, and keeps the summary of the whole session", () => {
    show(fixtures["repeated-failing-command"]);
    press("Failures only");
    const ids = rows().map((row) => `#${encodeURIComponent(row.id)}`);
    expect(overviewLinks().length).toBeGreaterThan(0);
    expect(overviewLinks().every((link) => ids.includes(link.getAttribute("href") ?? ""))).toBe(
      true,
    );
    expect(screen.getByText("4 of 5 steps failed")).toBeDefined();
    press("Failures only");
    press("Prompt");
    expect(overviewLinks()).toHaveLength(1);
  });

  it("keeps the filter when events arrive", () => {
    const stored = (events: SessionEvent[]) =>
      events.map((event, index) => ({ position: index + 1, event }));
    const first = event(0, "prompt.submitted", { text: "First" });
    const { rerender } = render(<Timeline events={stored([first])} />);
    press("Prompt");
    const more = [
      event(1, "session.resumed", {}),
      event(2, "prompt.submitted", { text: "Second" }),
    ];
    rerender(<Timeline events={stored([first, ...more])} />);
    expect(texts()).toEqual(["Prompt | First", "Prompt | Second"]);
  });
});

describe("gap notice", () => {
  const notice = () => screen.queryByRole("status");
  const title = "This timeline may be incomplete";
  const warning = (code: EventOf<"collector.warning">["payload"]["code"]) =>
    event(1, "collector.warning", { code, message: "Invented" });

  it.each(Object.entries(fixtures))("is only shown for a partial capture: %s", (name, events) => {
    show(events);
    expect(notice() !== null).toBe(name === "partial-capture");
  });

  it("says what is missing, and shows only that when asked", () => {
    show(fixtures["partial-capture"]);
    expect(notice()?.textContent).toContain(title);
    expect(notice()?.textContent).toContain(
      "2 transcript lines could not be read, 1 transcript line could not be understood, " +
        "1 record of a type not known to LoopWatch yet, 1 tool output only stored in shortened form",
    );
    fireEvent.click(screen.getByRole("button", { name: "Show gaps" }));
    expect(rows()).toHaveLength(5);
    expect(texts().every((text) => /^(Collector|Unmapped) /.test(text))).toBe(true);
    expect(notice()).not.toBeNull();
  });

  it("finds gaps that the filter would hide, without adding types the session does not have", () => {
    show([event(0, "prompt.submitted", { text: "Go" }), warning("unreadable-line")]);
    fireEvent.click(screen.getByRole("button", { name: /^Failures only/ }));
    fireEvent.click(screen.getByRole("button", { name: "Show gaps" }));
    expect(rows()).toHaveLength(1);
    expect(screen.queryByRole("button", { name: /^Unmapped/ })).toBeNull();
  });

  it("does not say that events are missing when only output was cut", () => {
    show([warning("missing-output")]);
    expect(notice()?.textContent).toContain("Some output is incomplete");
    expect(notice()?.textContent).not.toContain(title);
  });

  it("counts a line that failed in several ways once", () => {
    const raw = { file: "s.jsonl", offset: 10 };
    show([
      { ...warning("mapping-failed"), raw },
      { ...warning("mapping-failed"), raw },
      { ...warning("mapping-failed"), raw: { ...raw, offset: 20 } },
    ]);
    expect(notice()?.textContent).toContain("2 transcript lines could not be understood");
  });

  it("appears when a gap arrives in a live session", () => {
    const stored = (events: SessionEvent[]) =>
      events.map((event, index) => ({ position: index + 1, event }));
    const prompt = event(0, "prompt.submitted", { text: "Go" });
    const { rerender } = render(<Timeline events={stored([prompt])} />);
    expect(notice()).toBeNull();
    rerender(<Timeline events={stored([prompt, event(1, "unmapped", { recordType: "new" })])} />);
    expect(notice()?.textContent).toContain(title);
  });
});
