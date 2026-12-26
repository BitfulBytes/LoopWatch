import { expect, it } from "bun:test";
import { homedir } from "node:os";
import { join } from "node:path";
import { isTranscript, transcriptRoot } from "./find-transcripts.ts";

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
