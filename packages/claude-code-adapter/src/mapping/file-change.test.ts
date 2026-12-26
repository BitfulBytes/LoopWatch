import { describe, expect, it } from "bun:test";
import { type AgentEventOf, agentEventSchema } from "@loopwatch/shared";
import { identifyTranscript } from "../identify-transcript.ts";
import { createTranscriptMapper } from "./map-transcript.ts";
import type { JsonObject } from "./record.ts";
import { FILE, SESSION, storedLines, toolCall, toolResult } from "./sample-lines.ts";

const PATH = "/work/demo/clock.ts";
const CREATED = `File created successfully at: ${PATH}`;
const UPDATED = `The file ${PATH} has been updated successfully.`;
const SUBAGENT_FILE = `/transcripts/-work-demo/${SESSION}/subagents/agent-a1.jsonl`;

/** Maps a transcript, and checks the file changes in it against the schema. */
function changes(records: JsonObject[], file = FILE): AgentEventOf<"file.changed">[] {
  const mapLine = createTranscriptMapper(identifyTranscript(file), {
    repositoryPath: "/work/demo",
    launchedByCallId: null,
  });
  const events = storedLines(records, file).flatMap(mapLine);
  expect(events.filter((event) => event.type === "collector.warning")).toEqual([]);
  return events.flatMap((event) => {
    if (event.type !== "file.changed") return [];
    expect(agentEventSchema.parse(event)).toEqual(event);
    return [event];
  });
}

/** A call to a file tool and its result. */
function call(tool: string, input: JsonObject, text: string, details?: unknown, isError = false) {
  return [
    toolCall("c1", "p1", "call-1", tool, input),
    toolResult("t1", "c1", "call-1", text, details, isError),
  ];
}

const write = { file_path: PATH, content: "tick\n" };
const edit = { file_path: PATH, old_string: "tick", new_string: "tock" };

function hunk(oldStart: number, oldLines: number, newStart: number, newLines: number) {
  return (...lines: string[]) => ({ oldStart, oldLines, newStart, newLines, lines });
}

describe("file changes", () => {
  it("belong to the completed call on the same line", () => {
    const [event] = changes(call("Write", write, CREATED, { type: "create" }));
    expect(event).toMatchObject({
      id: `${SESSION}:t1:file.changed`,
      actor: "tool",
      callId: "call-1",
      parentEventId: `${SESSION}:t1:tool.call.completed`,
      inferred: false,
    });
  });

  it("have no diff for a new file, because the transcript has none", () => {
    const details = { type: "create", filePath: PATH, content: "tick\n", structuredPatch: [] };
    const [event] = changes(call("Write", write, CREATED, details));
    expect(event?.payload).toEqual({ path: PATH, operation: "created", diff: null });
  });

  it("have every hunk of an edit", () => {
    const structuredPatch = [
      hunk(1, 2, 1, 2)("-tick", "+tock", " end"),
      hunk(9, 1, 9, 1)("-tick", "+tock", "\\ No newline at end of file"),
    ];
    const [event] = changes(call("Edit", edit, UPDATED, { filePath: PATH, structuredPatch }));
    expect(event?.payload).toEqual({
      path: PATH,
      operation: "modified",
      diff: [
        "@@ -1,2 +1,2 @@",
        "-tick",
        "+tock",
        " end",
        "@@ -9,1 +9,1 @@",
        "-tick",
        "+tock",
        "\\ No newline at end of file",
      ].join("\n"),
    });
  });

  it("are modifications when a whole file is written again", () => {
    const structuredPatch = [hunk(1, 1, 1, 1)("-tock", "+tick")];
    const details = { type: "update", filePath: PATH, structuredPatch };
    const [event] = changes(call("Write", write, UPDATED, details));
    expect(event?.payload).toMatchObject({
      operation: "modified",
      diff: "@@ -1,1 +1,1 @@\n-tock\n+tick",
    });
  });

  it("do not say whether an edit that replaces nothing created the file", () => {
    const input = { ...edit, old_string: "" };
    const structuredPatch = [hunk(1, 0, 1, 1)("+tock")];
    const [event] = changes(call("Edit", input, UPDATED, { originalFile: "", structuredPatch }));
    expect(event?.payload).toEqual({
      path: PATH,
      operation: null,
      diff: "@@ -0,0 +1,1 @@\n+tock",
    });
  });

  it("include notebooks, which have no diff", () => {
    const path = "/work/demo/clock.ipynb";
    const input = { notebook_path: path, cell_id: "a", new_source: "tock" };
    const details = { ...input, original_file: "{}", updated_file: "{}" };
    const [event] = changes(call("NotebookEdit", input, "Updated cell a with tock", details));
    expect(event?.payload).toEqual({ path, operation: "modified", diff: null });
  });

  it.each([
    ["Write", write, CREATED, "created"],
    ["Write", write, UPDATED, "modified"],
    ["Write", write, "Words from another version", null],
    ["Edit", edit, UPDATED, "modified"],
  ] as const)("in a subagent have no diff: %s, %#", (tool, input, text, operation) => {
    const [event] = changes(call(tool, input, text), SUBAGENT_FILE);
    expect(event?.payload).toEqual({ path: PATH, operation, diff: null });
    expect(event?.subagent?.id).toBe("a1");
  });

  it("have no diff when it has a shape we do not know", () => {
    const [event] = changes(call("Edit", edit, UPDATED, { structuredPatch: [{ lines: "?" }] }));
    expect(event?.payload).toEqual({ path: PATH, operation: "modified", diff: null });
  });

  it("find their call when parallel results arrive in another order", () => {
    const events = changes([
      toolCall("c1", "p1", "call-1", "Write", { ...write, file_path: "/work/demo/a" }),
      toolCall("c2", "c1", "call-2", "Write", { ...write, file_path: "/work/demo/b" }),
      toolResult("t2", "c2", "call-2", CREATED),
      toolResult("t1", "c1", "call-1", CREATED),
    ]);
    expect(events.map((event) => [event.callId, event.payload.path])).toEqual([
      ["call-2", "/work/demo/b"],
      ["call-1", "/work/demo/a"],
    ]);
  });

  it.each<[string, JsonObject[]]>([
    [
      "a failed edit",
      call("Edit", edit, "<tool_use_error>String not found</tool_use_error>", "Error", true),
    ],
    ["a call without a result", call("Edit", edit, UPDATED).slice(0, 1)],
    ["reading a file", call("Read", { file_path: PATH }, "tick")],
    ["a shell command", call("Bash", { command: `echo tick > ${PATH}` }, "")],
  ])("are not reported for %s", (_, records) => {
    expect(changes(records)).toEqual([]);
  });
});
