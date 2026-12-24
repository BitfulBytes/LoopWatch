import { describe, expect, it } from "bun:test";
import { type AgentEvent, type AgentEventOf, type AgentEventType, eventId } from "./event.ts";
import { sessionTitle } from "./session-title.ts";

let sequence = 0;
/** Events are in the order they are made. */
function event<T extends AgentEventType>(
  type: T,
  payload: AgentEventOf<T>["payload"],
  more: Partial<Pick<AgentEvent, "actor" | "copiedByFork">> = {},
): AgentEvent {
  sequence++;
  return {
    id: eventId("s", { uuid: `record-${sequence}` }, type),
    schemaVersion: 1,
    sessionId: "s",
    repository: { path: "/work/demo", branch: null },
    source: { name: "claude-code", version: null },
    subagent: null,
    sequence,
    occurredAt: null,
    receivedAt: "2026-01-02T03:04:05.678Z",
    actor: "user",
    inferred: false,
    copiedByFork: false,
    raw: null,
    callId: null,
    parentEventId: null,
    type,
    payload,
    ...more,
  } as AgentEvent;
}

const prompt = (text: string) => event("prompt.submitted", { text });
const quote = (text: string) => event("message.relayed", { text });
const note = (text: string) =>
  event("message.relayed", { text, isNote: true }, { actor: "assistant" });
const named = (name: string | null) => event("session.named", { name });
const reply = () => event("assistant.message", { text: "Done.", modelResponse: null, error: null });

describe("a title", () => {
  it("is the latest name, whatever order the events are in", () => {
    const events = [quote("Fix it"), note("Start"), reply(), named("Clock"), named("Alarm clock")];
    expect(sessionTitle(events)).toBe("Alarm clock");
    expect(sessionTitle(events.toReversed())).toBe("Alarm clock");
  });

  it("is the first request again when the name was removed", () => {
    expect(sessionTitle([prompt("Fix it"), named("Clock"), named(null)])).toBe("Fix it");
  });

  it("is the note that a session started with", () => {
    expect(sessionTitle([quote("Fix it"), note("Fix the clock"), prompt("Go on")])).toBe(
      "Fix the clock",
    );
  });

  it("is not a note that came later, or to a session that the user started", () => {
    expect(sessionTitle([quote("Fix it"), reply(), note("It is merged")])).toBe("Fix it");
    expect(sessionTitle([prompt("Fix it"), note("It is merged")])).toBe("Fix it");
  });

  it("is the first request when the note is empty", () => {
    expect(sessionTitle([quote("Fix it"), note(" \n ")])).toBe("Fix it");
  });

  it("is the fork's own, and its parent's only while the fork has nothing else", () => {
    const copied = event("session.named", { name: "Parent" }, { copiedByFork: true });
    expect(sessionTitle([copied, prompt("Try again")])).toBe("Try again");
    expect(sessionTitle([copied])).toBe("Parent");
  });

  it("is unknown when nothing was said", () => {
    expect(sessionTitle([])).toBeNull();
    expect(sessionTitle([reply(), prompt("  ")])).toBeNull();
  });
});

describe("the length of a title", () => {
  const titleOf = (text: string) => sessionTitle([prompt(text)]);

  it("is one line, the first with text", () => {
    expect(titleOf("\n\n  Fix the clock  \r\nIt is late.")).toBe("Fix the clock");
  });

  it("is at most 80 characters, cut between words", () => {
    const fits = "a".repeat(80);
    expect(titleOf(fits)).toBe(fits);
    expect(titleOf(`${"a".repeat(76)} bc defg`)).toBe(`${"a".repeat(76)}…`);
  });

  it("cuts a word that is too long itself, without splitting a character", () => {
    expect(titleOf(`See ${"🕰".repeat(90)}`)).toBe(`See ${"🕰".repeat(75)}…`);
  });
});
