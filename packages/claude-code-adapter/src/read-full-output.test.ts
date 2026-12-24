import { afterAll, beforeAll, expect, it } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readFullOutput } from "./read-full-output.ts";

let folder: string;

beforeAll(async () => {
  folder = await mkdtemp(join(tmpdir(), "loopwatch-"));
  await Bun.write(join(folder, "session-1/tool-results/b1.txt"), "all of it");
  await Bun.write(join(folder, "secret.txt"), "not an output");
});

afterAll(() => rm(folder, { recursive: true }));

function line(savedTo: string, type = "user") {
  const content = `<persisted-output>\nOutput too large (1MB). Full output saved to: ${savedTo}\n\nPreview`;
  return JSON.stringify({ type, message: { content: [{ type: "tool_result", content }] } });
}

const read = (text: string, file = "session-1.jsonl") =>
  readFullOutput({ file: join(folder, file), text });

it("finds the file, also when the transcripts were moved", async () => {
  expect(await read(line("/elsewhere/session-1/tool-results/b1.txt"))).toBe("all of it");
});

it("finds the file of a subagent in the folder of its session", async () => {
  const file = "session-1/subagents/agent-a1.jsonl";
  expect(await read(line("/x/b1.txt"), file)).toBe("all of it");
});

it.each([
  ["the file is gone", line("/x/b2.txt")],
  ["the path points outside the session", line("/x/tool-results/../../secret.txt")],
  ["the path is a folder", line("..")],
  ["the line is not a result", line("/x/b1.txt", "assistant")],
  ["the line is broken", `${line("/x/b1.txt")}}`],
  ["nothing was cut", JSON.stringify({ type: "user", message: { content: "Hello" } })],
])("reads nothing when %s", async (_, text) => {
  expect(await read(text)).toBeNull();
});
