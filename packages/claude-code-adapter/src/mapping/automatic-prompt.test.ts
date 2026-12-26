import { describe, expect, it } from "bun:test";
import { type AgentEvent, agentEventSchema } from "@loopwatch/shared";
import { identifyTranscript } from "../identify-transcript.ts";
import { createTranscriptMapper } from "./map-transcript.ts";
import type { JsonObject } from "./record.ts";
import {
  attachment,
  FILE,
  prompt,
  reply,
  storedLines,
  system,
  userMessage,
} from "./sample-lines.ts";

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

/** Who sent each prompt, and its text. */
const prompts = (records: JsonObject[]) =>
  map(records, "prompt.submitted").map((event) => [
    event.actor,
    event.type === "prompt.submitted" && event.payload.text,
  ]);

const fire = (more: JsonObject = {}) =>
  system("f1", "r1", "scheduled_task_fire", { content: "Running scheduled task", ...more });
const message = (parentUuid: string, more: JsonObject = {}) =>
  userMessage("u1", parentUuid, "Check the build", { isMeta: true, ...more });

describe("a prompt from a schedule", () => {
  it("is the message that follows", () => {
    expect(prompts([fire(), message("f1"), reply("r2", "u1", "Fine")])).toEqual([
      ["system", "Check the build"],
    ]);
  });

  it("can have other records in between", () => {
    const between = attachment("a1", "f1", { type: "date" });
    expect(prompts([fire(), between, message("a1")])).toEqual([["system", "Check the build"]]);
  });

  it("is shown once when the schedule names it, also without a message", () => {
    const named = fire({ prompt: "Check the build" });
    expect(prompts([named, message("f1")])).toEqual([["system", "Check the build"]]);
    expect(prompts([named, reply("r2", "f1", "Fine")])).toEqual([["system", "Check the build"]]);
  });

  it("is not confused with what the user sends next", () => {
    const own = prompt("p2", "f1", "Stop that");
    expect(prompts([fire(), own])).toEqual([["user", "Stop that"]]);
    const later = [fire(), message("f1"), reply("r2", "u1", "Fine"), prompt("p2", "r2", "Thanks")];
    expect(prompts(later)[1]).toEqual(["user", "Thanks"]);
    expect(prompts([fire(), message("another")])).toEqual([]);
  });

  it("shows a command as it was typed", () => {
    const command =
      "<command-message>loop</command-message>\n<command-name>/loop</command-name>\n<command-args>check</command-args>";
    expect(prompts([fire(), userMessage("u1", "f1", command)])).toEqual([
      ["system", "/loop check"],
    ]);
  });
});

describe("other prompts that nobody typed", () => {
  it("come from Claude Code going on after a usage limit", () => {
    const origin = { kind: "auto-continuation" };
    expect(prompts([message("r1", { origin })])).toEqual([["system", "Check the build"]]);
  });

  it("come from a pull request that is watched", () => {
    const text = "<ci-monitor-event>The lint check failed</ci-monitor-event>";
    expect(prompts([userMessage("u1", "r1", text), prompt("u2", "u1", text)])).toEqual([
      ["system", "The lint check failed"],
      ["system", "The lint check failed"],
    ]);
  });
});
