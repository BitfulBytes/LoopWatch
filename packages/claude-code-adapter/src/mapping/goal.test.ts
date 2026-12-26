import { describe, expect, it } from "bun:test";
import { type AgentEvent, agentEventSchema } from "@loopwatch/shared";
import { identifyTranscript } from "../identify-transcript.ts";
import { createTranscriptMapper } from "./map-transcript.ts";
import type { JsonObject } from "./record.ts";
import { attachment, FILE, storedLines } from "./sample-lines.ts";

/** Maps a transcript, checks every event against the schema and gives those of the types asked for. */
function map(records: JsonObject[], ...types: AgentEvent["type"][]): AgentEvent[] {
  const mapLine = createTranscriptMapper(identifyTranscript(FILE), {
    repositoryPath: "/work/demo",
    launchedByCallId: null,
  });
  const events = storedLines(records).flatMap(mapLine);
  for (const event of events) expect(agentEventSchema.parse(event)).toEqual(event);
  expect(events.filter(({ type }) => type === "unmapped")).toEqual([]);
  return events.filter(({ type }) => types.includes(type));
}

describe("goals", () => {
  it("are set, checked and reached", () => {
    const check = (more: JsonObject) =>
      attachment("g1", "p1", { type: "goal_status", condition: "Tests pass", ...more });
    const events = map(
      [
        check({ met: false, sentinel: true }),
        check({ met: false, reason: "One fails" }),
        check({ met: true, reason: "All pass", iterations: 2 }),
      ],
      "goal.updated",
    );
    expect(events.map(({ payload }) => payload)).toEqual([
      { status: "set", goal: "Tests pass", reason: null },
      { status: "not-reached", goal: "Tests pass", reason: "One fails" },
      { status: "reached", goal: "Tests pass", reason: "All pass" },
    ]);
  });
});
