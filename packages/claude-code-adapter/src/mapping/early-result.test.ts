import { describe, expect, it } from "bun:test";
import { type AgentEvent, agentEventSchema } from "@loopwatch/shared";
import { toTimeline } from "@loopwatch/shared/timeline";
import { identifyTranscript } from "../identify-transcript.ts";
import { createTranscriptMapper } from "./map-transcript.ts";
import type { JsonObject } from "./record.ts";
import {
  FILE,
  prompt,
  reply,
  storedLines,
  toolCall,
  toolResult,
  userMessage,
} from "./sample-lines.ts";

/** Maps a transcript as it is stored: an event that comes again replaces the first one. */
function map(records: JsonObject[]): AgentEvent[] {
  const mapLine = createTranscriptMapper(identifyTranscript(FILE), {
    repositoryPath: "/work",
    launchedByCallId: null,
  });
  const events = new Map<string, AgentEvent>();
  for (const event of storedLines(records).flatMap(mapLine)) {
    expect(agentEventSchema.parse(event)).toEqual(event);
    const known = events.get(event.id);
    if (known) expect(event.sequence).toBeGreaterThan(known.sequence);
    events.set(event.id, event);
  }
  const sequences = [...events.values()].map(({ sequence }) => sequence);
  expect(new Set(sequences).size).toBe(sequences.length);
  return [...events.values()];
}

/** The events by ID, without what says where the line was. */
function withoutPlace(events: AgentEvent[]) {
  return events
    .map(({ sequence, raw, ...event }) => event)
    .toSorted((a, b) => a.id.localeCompare(b.id));
}

const order = (events: AgentEvent[]) => toTimeline(events).map(({ event }) => event.id);

const at = (record: JsonObject, seconds: number) => ({
  ...record,
  timestamp: new Date(Date.UTC(2026, 0, 2, 3, 4, seconds)).toISOString(),
});
const byRule = { permissionDecision: { decision: "accept", source: "config" } };
const byUser = { permissionDecision: { decision: "reject", source: "user_reject" } };

const first = at(prompt("p1", null, "Go"), 0);
const bash = at(toolCall("c1", "p1", "call-1", "Bash", { command: "ls" }), 1);
const write = at(toolCall("c1", "p1", "call-1", "Write", { file_path: "/work/a" }), 1);
const result = (content: string, isError = false, more: JsonObject = {}) =>
  at({ ...toolResult("t1", "c1", "call-1", content, undefined, isError), ...more }, 3);
const last = at(reply("r1", "t1", "Done"), 4);

describe("a result written before its request", () => {
  it.each<[string, JsonObject, JsonObject, string]>([
    ["a command that completed", bash, result("a"), "command.completed"],
    ["a command that failed", bash, result("Exit code 2", true), "command.failed"],
    ["an approved command", bash, result("a", false, byRule), "approval.granted"],
    ["a refused command", bash, result("No", true, byUser), "approval.denied"],
    ["a file change", write, result("File created successfully at: /work/a"), "file.changed"],
  ])("gives the same events in the same order for %s", (_, request, answer, type) => {
    const usual = map([first, request, answer, last]);
    const early = map([first, answer, request, last]);
    expect(usual.map((event) => event.type)).toContain(type as AgentEvent["type"]);
    expect(withoutPlace(early)).toEqual(withoutPlace(usual));
    expect(order(early)).toEqual(order(usual));
  });

  it("is matched by call ID, also with other lines and calls in between", () => {
    const other = at(toolCall("c2", "p1", "call-2", "Bash", { command: "pwd" }), 1);
    const otherResult = at(toolResult("t2", "c2", "call-2", "/work"), 2);
    const usual = map([first, bash, other, otherResult, result("a"), last]);
    const early = map([first, result("a"), otherResult, other, last, bash]);
    expect(withoutPlace(early)).toEqual(withoutPlace(usual));
  });

  it("does not repeat other results on the same line", () => {
    const other = at(toolCall("c2", "p1", "call-2", "Read", {}), 1);
    const block = (id: string) => ({ type: "tool_result", tool_use_id: id, content: id });
    const both = at(userMessage("t1", "c1", ["call-1", "call-2", "call-3"].map(block)), 3);
    const third = at(toolCall("c3", "p1", "call-3", "Read", {}), 1);
    const mapLine = createTranscriptMapper(identifyTranscript(FILE), {
      repositoryPath: "/work",
      launchedByCallId: null,
    });
    const ended = storedLines([first, other, both, bash, third]).map((line) =>
      mapLine(line).flatMap(({ type, callId }) => (type === "tool.call.completed" ? callId : [])),
    );
    expect(ended).toEqual([[], [], ["call-1", "call-2", "call-3"], ["call-1"], ["call-3"]]);
  });

  it("is reported at once, and points to its own line", () => {
    const events = map([first, result("a")]);
    expect(events.at(-1)).toMatchObject({
      type: "tool.call.completed",
      payload: { output: "a", durationMs: null },
    });
    const completed = map([first, result("a"), bash]).filter(({ callId, type }) => {
      return callId === "call-1" && type.endsWith(".completed");
    });
    const { offset } = storedLines([first, result("a")])[1] ?? {};
    expect(completed.map(({ raw }) => raw?.offset)).toEqual([offset, offset]);
  });
});
