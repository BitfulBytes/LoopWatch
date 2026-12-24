import { describe, expect, it } from "bun:test";
import { agentEventSchema } from "@loopwatch/shared";
import { createTranscriptMapper } from "./map-transcript.ts";
import type { JsonObject } from "./record.ts";
import { FILE, prompt, reply, storedLines, system, userMessage } from "./sample-lines.ts";

/** The events of a system record in the middle of a conversation, without the conversation's own. */
function map(...records: JsonObject[]) {
  const mapLine = createTranscriptMapper(FILE, {
    repositoryPath: "/work/demo",
    launchedByCallId: null,
  });
  const start = [prompt("p1", null, "Fix the clock"), reply("r1", "p1", "Done.")];
  const events = storedLines([...start, ...records]).flatMap(mapLine);
  for (const event of events) expect(agentEventSchema.parse(event)).toEqual(event);
  return events.slice(3).map(({ type, actor, payload }) => ({ type, actor, payload }));
}

describe("compacting", () => {
  const compacted = (compactMetadata?: JsonObject) =>
    map(system("c1", null, { subtype: "compact_boundary", compactMetadata }))[0];

  it("keeps what started it, the tokens before and after, and how long it took", () => {
    const details = { trigger: "manual", preTokens: 160_000, postTokens: 9000, durationMs: 42_000 };
    expect(compacted(details)).toEqual({
      type: "context.compacted",
      actor: "system",
      payload: {
        removed: "conversation",
        trigger: "manual",
        tokensBefore: 160_000,
        tokensAfter: 9000,
        durationMs: 42_000,
      },
    });
  });

  it("leaves empty what an older version does not say", () => {
    const unknown = { tokensAfter: null, durationMs: null };
    expect(compacted({ trigger: "auto", preTokens: 160_000 })?.payload).toMatchObject(unknown);
    expect(compacted()?.payload).toMatchObject({ trigger: null, tokensBefore: null, ...unknown });
  });

  it("does not turn the summary into a prompt", () => {
    const boundary = system("c1", null, { subtype: "compact_boundary", logicalParentUuid: "r1" });
    const summary = userMessage("s1", "c1", "So far...", { isCompactSummary: true });
    expect(map(boundary, summary).map(({ type }) => type)).toEqual(["context.compacted"]);
  });

  it("of only tool output works out the tokens after it from what was saved", () => {
    const microcompactMetadata = { trigger: "auto", preTokens: 90_000, tokensSaved: 50_000 };
    const [event] = map(
      system("c1", "r1", { subtype: "microcompact_boundary", microcompactMetadata }),
    );
    expect(event?.payload).toEqual({
      removed: "tool-output",
      trigger: "auto",
      tokensBefore: 90_000,
      tokensAfter: 40_000,
      durationMs: null,
    });
  });
});

describe("a model fallback", () => {
  const models = { originalModel: "model-a", fallbackModel: "model-b" };
  const refusal = system("f1", "r1", {
    subtype: "model_refusal_fallback",
    ...models,
    scope: "session",
    apiRefusalCategory: "example",
    content: "Switched to Model B.",
    retractedMessageUuids: ["not-in-the-transcript"],
  });

  it("after a refusal names both models and the category", () => {
    expect(map(refusal)).toEqual([
      {
        type: "model.changed",
        actor: "system",
        payload: {
          from: "model-a",
          to: "model-b",
          reason: "refusal",
          refusalCategory: "example",
          onlyThisReply: false,
          message: "Switched to Model B.",
        },
      },
    ]);
  });

  it("can be for one reply only", () => {
    expect(map({ ...refusal, scope: "local" })[0]?.payload).toMatchObject({ onlyThisReply: true });
    const { scope: _, ...older } = refusal as JsonObject;
    expect(map(older)[0]?.payload).toMatchObject({ onlyThisReply: false });
  });

  it("is shown once when the reply repeats it in a block", () => {
    const block = { type: "fallback", from: { model: "model-a" }, to: { model: "model-b" } };
    const message = { role: "assistant", model: "model-b", content: [block] };
    expect(map(reply("r2", "r1", "", { message }), refusal)).toEqual(map(refusal));
  });

  it("because the user did not agree has its own reason", () => {
    const [event] = map(
      system("f1", "r1", {
        subtype: "model_consent_fallback",
        ...models,
        content: "Model A requires usage credits",
      }),
    );
    expect(event).toMatchObject({
      type: "model.changed",
      payload: { reason: "consent", refusalCategory: null },
    });
  });
});

describe("notices", () => {
  const notice = (level: string, content: string, more: JsonObject = {}) =>
    map(system("n1", "r1", { subtype: "informational", level, content, ...more }));

  it("keep their level, and their text without terminal codes", () => {
    expect(notice("warning", "\n\u001b[1mUnknown command\u001b[22m: /tidy")).toEqual([
      {
        type: "agent.notice",
        actor: "system",
        payload: { level: "warning", text: "Unknown command: /tidy" },
      },
    ]);
  });

  it("leave out hooks that ran and worked, but not what looks like it", () => {
    const hook = { toolUseID: "call-1" };
    const done = "\u001b[1mStop\u001b[22m [demo-hook] completed successfully";
    expect(notice("info", "Running \u001b[1mPostToolUse:Edit\u001b[22m...", hook)).toEqual([]);
    expect(notice("info", done, hook)).toEqual([]);
    expect(notice("info", "Stop [demo-hook] failed", hook)).toHaveLength(1);
    expect(notice("warning", done, hook)).toHaveLength(1);
    expect(notice("info", done)).toHaveLength(1);
  });

  it("say that running subagents were stopped", () => {
    expect(map(system("k1", "r1", { subtype: "agents_killed" }))).toEqual([
      { type: "subagents.stopped", actor: "system", payload: {} },
    ]);
  });
});
