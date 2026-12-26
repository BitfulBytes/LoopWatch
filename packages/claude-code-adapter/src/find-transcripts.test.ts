import { expect, it } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { join, relative } from "node:path";
import { findTranscripts, isTranscript, transcriptRoot } from "./find-transcripts.ts";
import { identifyTranscript } from "./identify-transcript.ts";

it("looks in the home folder unless CLAUDE_CONFIG_DIR is set", () => {
  expect(transcriptRoot({})).toBe(join(homedir(), ".claude", "projects"));
  expect(transcriptRoot({ CLAUDE_CONFIG_DIR: "/config" })).toBe(join("/config", "projects"));
});

it.each([
  ["repo/session.jsonl", true],
  ["repo/session/subagents/agent-1.jsonl", true],
  ["repo/session/subagents/agent-1.meta.json", false],
  ["repo/session/subagents/workflows/wf_1/agent-1.jsonl", true],
  ["repo/session/subagents/workflows/wf_1/journal.jsonl", false],
  ["repo/session/tool-results/output.jsonl", false],
  ["stray.jsonl", false],
  ["../repo/session.jsonl", false],
])("%s is a transcript: %p", (path, expected) => {
  expect(isTranscript("/root", join("/root", path))).toBe(expected);
});

it("finds the agents of a workflow", async () => {
  const root = await mkdtemp(join(tmpdir(), "loopwatch-"));
  try {
    const files = [
      "repo/s1.jsonl",
      "repo/s1/subagents/agent-1.jsonl",
      "repo/s1/subagents/workflows/wf_1/agent-2.jsonl",
    ];
    for (const file of [...files, "repo/s1/subagents/workflows/wf_1/journal.jsonl"]) {
      await Bun.write(join(root, file), "");
    }
    const found = await findTranscripts(root, (error) => {
      throw error;
    });
    expect(found.map((file) => relative(root, file)).sort()).toEqual(files);
    expect(found.map((file) => identifyTranscript(file).sessionId)).toEqual(["s1", "s1", "s1"]);
  } finally {
    await rm(root, { recursive: true });
  }
});
