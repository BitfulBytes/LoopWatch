import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { exampleTranscript } from "@loopwatch/fixtures/example-transcript";
import type { AgentEvent, AgentEventOf, AgentEventType } from "@loopwatch/shared";
import { collectCalls } from "@loopwatch/shared/calls";
import { toTimeline } from "@loopwatch/shared/timeline";
import { createTranscriptChecker, type Transcript } from "./check-transcripts.ts";
import { isTranscript } from "./find-transcripts.ts";
import { identifyTranscript } from "./identify-transcript.ts";
import { identifyRecords } from "./mapping/identify-records.ts";
import { createTranscriptMapper } from "./mapping/map-transcript.ts";
import { splitLines } from "./mapping/split-lines.ts";
import { readLaunchingCall } from "./read-launching-call.ts";

let folder: string;
let transcripts: Transcript[];
let events: AgentEvent[];

// Read from a folder like Claude Code's own, so that the paths are tested too.
beforeAll(async () => {
  folder = await mkdtemp(join(tmpdir(), "loopwatch-"));
  for (const { path, text } of exampleTranscript) await Bun.write(join(folder, path), text);
  const files = exampleTranscript
    .map(({ path }) => join(folder, path))
    .filter((file) => isTranscript(folder, file));
  transcripts = await Promise.all(files.map(readTranscript));
  events = transcripts.flatMap(({ file, lines, launchedByCallId }) =>
    lines.flatMap(
      createTranscriptMapper(identifyTranscript(file), {
        repositoryPath: "/work/bookshop-api",
        launchedByCallId,
      }),
    ),
  );
});

afterAll(() => rm(folder, { recursive: true }));

async function readTranscript(file: string): Promise<Transcript> {
  const receivedAt = new Date().toISOString();
  const lines = splitLines(await Bun.file(file).bytes(), { file, receivedAt });
  return { file, lines, launchedByCallId: await readLaunchingCall(file) };
}

const ofType = <T extends AgentEventType>(type: T) =>
  events.filter((event): event is AgentEventOf<T> => event.type === type);

const calls = () => collectCalls(toTimeline(events));

describe("the example transcript", () => {
  it("has nothing that LoopWatch does not know", () => {
    const checker = createTranscriptChecker();
    checker.addSession(transcripts);
    const report = checker.report();
    expect(report).toMatchObject({ sessions: 1, transcripts: 2, problems: [] });
    expect(report.shapes.filter(({ known }) => !known)).toEqual([]);
  });

  it("says in its lines which session and subagent each file belongs to", () => {
    for (const { file, lines } of transcripts) {
      expect(identifyRecords(lines)).toEqual(identifyTranscript(file));
    }
  });

  it("has 40 to 80 steps in about 20 minutes", () => {
    expect(calls().length).toBeWithin(40, 81);
    const times = events.map(({ occurredAt }) => Date.parse(occurredAt ?? ""));
    const minutes = (Math.max(...times) - Math.min(...times)) / 60_000;
    expect(minutes).toBeWithin(15, 25);
  });

  it("has prompts, replies and file changes with a diff", () => {
    expect(ofType("prompt.submitted")).toHaveLength(2);
    expect(ofType("assistant.message").length).toBeGreaterThan(5);
    const changes = ofType("file.changed");
    expect(changes.length).toBeGreaterThan(5);
    for (const { payload } of changes) expect(payload.diff).toStartWith("@@ ");
  });

  it("has a test that fails, and passes after a file change", () => {
    const command = "npm test -- tests/reports/daily-sales.test.ts";
    const runs = calls().filter((call) => call.command === command);
    expect(runs.map(({ result }) => result)).toEqual(["error", "completed"]);
    expect(ofType("test.started")).toHaveLength(6);
    const [failed, passed] = runs.map(({ resultAt }) => resultAt ?? Number.NaN);
    const changedAt = ofType("file.changed").map(({ occurredAt }) => Date.parse(occurredAt ?? ""));
    expect(changedAt.some((at) => at > Number(failed) && at < Number(passed))).toBe(true);
  });

  it("waits for the user to approve a call", () => {
    expect(ofType("approval.granted")).toMatchObject([{ actor: "user" }]);
    const waits = calls().flatMap(({ approvalWaitMs }) => approvalWaitMs ?? []);
    expect(waits).toHaveLength(1);
    expect(waits[0]).toBeGreaterThan(60_000);
  });

  it("has a subagent that worked while the main agent did", () => {
    const [launch] = ofType("tool.call.started").filter(({ payload }) => payload.tool === "Agent");
    const own = events.filter(({ subagent }) => subagent !== null);
    expect(own.length).toBeGreaterThan(5);
    for (const { subagent } of own) expect(subagent?.launchedByCallId).toBe(launch?.callId ?? "");
  });

  it("has one long output, which Claude Code would not have cut", () => {
    const lengths = ofType("command.failed").map(({ payload }) => payload.output.length);
    const long = lengths.filter((length) => length > 5000);
    expect(long).toHaveLength(1);
    expect(long[0]).toBeLessThan(30_000);
  });
});
