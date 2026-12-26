import { describe, expect, it } from "bun:test";
import { type AgentEvent, agentEventSchema } from "@loopwatch/shared";
import { identifyTranscript } from "../identify-transcript.ts";
import { createTranscriptMapper } from "./map-transcript.ts";
import type { JsonObject } from "./record.ts";
import { FILE, storedLines, system } from "./sample-lines.ts";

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

/** The payload of a request that failed with the given error, before its second retry. */
function failed(error: JsonObject, more: JsonObject = {}) {
  const record = system("e1", "p1", "api_error", {
    retryAttempt: 2,
    maxRetries: 10,
    error,
    ...more,
  });
  return map([record], "model.request.failed")[0]?.payload;
}

describe("a model request that was tried again", () => {
  const nothing = { message: null, status: null, code: null, attempt: 2, maxAttempts: 10 };

  it("has the answer of the API", () => {
    const answer = { type: "error", error: { type: "overloaded_error", message: "Overloaded" } };
    const expected = { ...nothing, message: "Overloaded", status: 529 };
    expect(failed({ status: 529, error: answer })).toEqual(expected);
    expect(failed({ status: 529, error: { message: "Overloaded" } })).toEqual(expected);
  });

  it("has the connection error when there was no answer", () => {
    const connection = { code: "ECONNRESET", message: "reset" };
    expect(failed({ formatted: "Connection dropped", connection })).toEqual({
      ...nothing,
      message: "Connection dropped",
      code: "ECONNRESET",
    });
    const cause = { code: "ConnectionRefused" };
    expect(failed({ cause })).toEqual({ ...nothing, code: "ConnectionRefused" });
    expect(failed({}, { cause })).toEqual({ ...nothing, code: "ConnectionRefused" });
  });

  it("is kept when nothing says why", () => {
    expect(failed({})).toEqual(nothing);
  });
});
