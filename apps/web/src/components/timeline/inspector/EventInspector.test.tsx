import { afterEach, beforeEach, describe, expect, it, vi } from "bun:test";
import { fixtures } from "@loopwatch/fixtures";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { Router } from "wouter";
import { eventHash, sessionPath } from "@/routes.ts";
import type { EventOf, EventType, SessionEvent } from "../rows.ts";
import { Timeline } from "../Timeline.tsx";

// A fork's row asks for the name of its parent.
beforeEach(() => {
  window.history.replaceState(null, "", sessionPath("s"));
  vi.stubGlobal("fetch", () => new Promise(() => {}));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const timeline = (events: readonly SessionEvent[]) => (
  <Timeline events={events.map((event, index) => ({ position: index + 1, event }))} />
);

function openAt(events: readonly SessionEvent[], selected: SessionEvent | undefined) {
  window.history.replaceState(null, "", eventHash(selected?.id ?? ""));
  return render(timeline(events));
}

const panel = () => screen.getByRole("complementary", { name: "Event details" });
const title = () => within(panel()).getByRole("heading", { level: 2 }).textContent;
const row = (text: string) => {
  const found = screen.getAllByRole("listitem").find((item) => item.textContent?.includes(text));
  if (!found) throw new Error(`No row with ${text}`);
  return found;
};
const select = (text: string) => fireEvent.click(within(row(text)).getByRole("link"));

/** The value next to a name, or undefined when the panel leaves it out. */
const fact = (name: string) =>
  within(panel()).queryByText(name, { selector: "dt" })?.nextElementSibling?.textContent;
/** The text below a heading. */
const block = (heading: string) =>
  within(panel()).queryByRole("heading", { level: 3, name: heading })?.nextElementSibling
    ?.textContent;

const call = { callId: "call" };
/** An invented event. Its type is also its record, so each type can be used once per test. */
function event<T extends EventType>(
  sequence: number,
  type: T,
  payload: EventOf<T>["payload"],
  overrides: Partial<Pick<SessionEvent, "occurredAt"> & { callId: string }> = {},
): SessionEvent {
  return {
    ...fixtures["clean-run"][0],
    id: `s:record:${type}`,
    sessionId: "s",
    sequence,
    occurredAt: new Date(Date.UTC(2026, 0, 1, 12, 0, sequence)).toISOString(),
    callId: null,
    type,
    payload,
    ...overrides,
  } as SessionEvent;
}

const failingCommand = (output: string) => [
  event(0, "tool.call.started", { tool: "Bash", input: {}, modelResponse: null }, call),
  event(1, "command.started", { command: "bun test", cwd: "/work/demo" }, call),
  event(
    2,
    "tool.call.failed",
    { reason: "error", output, durationMs: 1200, approvalWaitMs: null },
    call,
  ),
  event(3, "command.failed", { reason: "error", output, exitCode: 2, durationMs: 1200 }, call),
];

describe("selecting", () => {
  it("opens an event, puts it in the address, and closes again", () => {
    render(timeline(fixtures["clean-run"]));
    expect(screen.queryByRole("complementary")).toBeNull();

    select("Let customers filter");
    const prompt = fixtures["clean-run"].find(({ type }) => type === "prompt.submitted");
    expect(window.location.hash).toBe(eventHash(prompt?.id ?? ""));
    expect(title()).toBe("prompt.submitted");
    expect(block("Prompt")).toBe("Let customers filter the book list by language.");
    expect(within(row("Let customers filter")).getByRole("link").getAttribute("aria-current")).toBe(
      "true",
    );
    expect(document.activeElement?.textContent).toBe("prompt.submitted");

    fireEvent.click(screen.getByRole("button", { name: "Close details" }));
    expect(screen.queryByRole("complementary")).toBeNull();
    expect(window.location.hash).toBe("");
    expect(document.activeElement).toBe(within(row("Let customers filter")).getByRole("link"));
  });

  it("stays on the page when the app is in a subfolder", () => {
    window.history.replaceState(null, "", `/LoopWatch${sessionPath("s")}`);
    render(<Router base="/LoopWatch">{timeline(fixtures["clean-run"])}</Router>);

    select("Let customers filter");
    expect(window.location.pathname).toBe(`/LoopWatch${sessionPath("s")}`);
    expect(title()).toBe("prompt.submitted");
  });

  it("keeps the selection and the focus when events arrive", () => {
    const [first, ...rest] = failingCommand("1 fail");
    const { rerender } = openAt([first as SessionEvent], first);
    expect(fact("Status")).toBe("No result yet");
    const close = screen.getByRole("button", { name: "Close details" });
    act(() => close.focus());

    rerender(timeline([first as SessionEvent, ...rest]));
    expect(fact("Status")).toBe("Failed");
    expect(document.activeElement).toBe(close);
  });
});

it("stays open when the filter hides the selected row", () => {
  const events = fixtures["repeated-failing-command"];
  openAt(
    events,
    events.find(({ type }) => type === "prompt.submitted"),
  );
  fireEvent.click(screen.getByRole("button", { name: /failures/i }));
  expect(
    screen.queryAllByRole("listitem").some((item) => item.textContent?.includes("Prompt")),
  ).toBe(false);
  expect(title()).toBe("prompt.submitted");
});

describe("direct link", () => {
  it("opens the event that the address names", () => {
    const events = failingCommand("1 fail");
    openAt(events, events[0]);
    expect(title()).toBe("Bash");
    expect(fact("Status")).toBe("Failed");
    expect(fact("Exit status")).toBe("2");
    expect(fact("Ran for")).toBe("1.2s");
    expect(fact("Event ID")).toBe("s:record:tool.call.started");
    expect(fact("Call ID")).toBe("call");
    expect(fact("Folder")).toBe("/work/demo");
    expect(block("Command")).toBe("bun test");
  });

  it("finds an event inside a step, and opens what was stored of it", () => {
    const events = failingCommand("1 fail");
    openAt(events, events[3]);
    expect(title()).toBe("Bash");
    expect(fact("Event ID")).toBe("s:record:command.failed");
    const open = [...panel().querySelectorAll("details")].filter((details) => details.open);
    expect(open).toHaveLength(1);
    expect(JSON.parse(open[0]?.querySelector("pre")?.textContent ?? "")).toEqual(events[3]);
  });

  it("says when the session has no such event", () => {
    openAt(failingCommand(""), event(0, "unmapped", { recordType: null }));
    expect(title()).toBe("Event not found");
  });

  it.each(Object.entries(fixtures))("opens every event of %s", (_name, events) => {
    for (const selected of events) {
      openAt(events, selected);
      expect(fact("Event ID")).toBe(selected.id);
      cleanup();
    }
  });
});

describe("content", () => {
  it("shows a large output in full", () => {
    const output = Array.from({ length: 20_000 }, (_, index) => `line ${index + 1}`).join("\n");
    const events = failingCommand(output);
    openAt(events, events[0]);
    expect(block("Output")).toBe(output);
  });

  it("says what was attached to a prompt", () => {
    const both = event(0, "prompt.submitted", { text: "Like this", attachments: ["image"] });
    openAt([both], both);
    expect(fact("Attached")).toBe("1 image");
    expect(block("Prompt")).toBe("Like this");
    cleanup();

    const only = event(0, "prompt.submitted", { text: "", attachments: ["document"] });
    openAt([only], only);
    expect(fact("Attached")).toBe("1 document");
    expect(block("Prompt")).toBeUndefined();
  });

  it("says what was not recorded", () => {
    const payload = { reason: "error", output: "", exitCode: null, durationMs: null } as const;
    const lost = event(0, "command.failed", payload, { ...call, occurredAt: null });
    openAt([lost], lost);
    expect(title()).toBe("Unknown tool");
    for (const name of ["Exit status", "Requested", "Finished", "Ran for", "Folder"]) {
      expect(fact(name)).toBe("Not recorded");
    }
    expect(block("Command")).toBe("Not recorded");
    expect(block("Output")).toBe("Empty");
  });

  it("does not say that a refused command ran", () => {
    const refused = [
      ...failingCommand("").slice(0, 2),
      event(2, "approval.denied", { decidedBy: "user" }, call),
      event(
        3,
        "tool.call.failed",
        { reason: "refused", output: "Not allowed", durationMs: null, approvalWaitMs: 9000 },
        call,
      ),
    ];
    openAt(refused, refused[0]);
    expect(fact("Status")).toBe("Refused");
    expect(fact("Refused by")).toBe("you");
    expect(fact("Waited for you")).toBe("9s");
    expect(fact("Ran for")).toBeUndefined();
    expect(fact("Exit status")).toBeUndefined();
  });

  it("shows a changed file, and inputs with their line breaks", () => {
    const input = { file_path: "/a.ts", content: "one\ntwo", replace_all: false };
    const diff = "@@ -1 +1 @@\n-a\n+b";
    const events = [
      event(0, "tool.call.started", { tool: "Edit", input, modelResponse: null }, call),
      event(1, "file.changed", { path: "/a.ts", operation: "modified", diff }, call),
    ];
    openAt(events, events[0]);
    expect(block("Input")).toBe("file_path: /a.ts\ncontent:\none\ntwo\nreplace_all: false");
    expect(block("Change to /a.ts")).toBe(diff);
  });

  it("shows content as text, never as HTML", () => {
    const events = failingCommand("<img src=x>");
    openAt(events, events[3]);
    expect(block("Output")).toBe("<img src=x>");
    expect(document.querySelector("img")).toBeNull();
  });
});
