import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type AgentEvent, agentEventSchema } from "@loopwatch/shared";
import { identifyTranscript } from "./identify-transcript.ts";
import { createTranscriptMapper } from "./mapping/map-transcript.ts";
import type { JsonObject } from "./mapping/record.ts";
import {
  prompt,
  reply,
  SESSION,
  storedLines,
  toolCall,
  toolResult,
  userMessage,
} from "./mapping/sample-lines.ts";
import { readLaunchingCall } from "./read-launching-call.ts";

let folder: string;

beforeAll(async () => {
  folder = await mkdtemp(join(tmpdir(), "loopwatch-"));
});

afterAll(() => rm(folder, { recursive: true }));

const mainFile = () => join(folder, `${SESSION}.jsonl`);
const subagentFile = (id: string) => join(folder, SESSION, "subagents", `agent-${id}.jsonl`);
const writeMeta = (id: string, text: string) =>
  Bun.write(subagentFile(id).replace(".jsonl", ".meta.json"), text);

describe("the launching call", () => {
  it("comes from the file beside the transcript", async () => {
    await writeMeta("ok", '{"agentType":"Explore","toolUseId":"call-1","spawnDepth":1}');
    expect(await readLaunchingCall(subagentFile("ok"))).toBe("call-1");
  });

  it("is null for a main transcript, also when a file is beside it", async () => {
    await Bun.write(join(folder, `${SESSION}.meta.json`), '{"toolUseId":"call-1"}');
    expect(await readLaunchingCall(mainFile())).toBeNull();
  });

  it("is null when the file is missing", async () => {
    expect(await readLaunchingCall(subagentFile("missing"))).toBeNull();
  });

  it.each(["", '{"toolUseId":"call', "[]", "null", "{}", '{"toolUseId":7}', '{"toolUseId":""}'])(
    "is null when the file holds %j",
    async (text) => {
      await writeMeta("damaged", text);
      expect(await readLaunchingCall(subagentFile("damaged"))).toBeNull();
    },
  );
});

/**
 * The main agent launches `a` and `b` in one response, and `a` launches `c`. Both `b` and `c` make
 * the same call, which would look like repetition without the links.
 */
describe("parallel and nested subagents", () => {
  const read = { file_path: "/work/demo/clock.ts" };
  const launch = (task: string) => ({ description: task, prompt: task });
  const readsClock = (id: string) => [
    userMessage(`${id}1`, null, "Read the clock"),
    toolCall(`${id}2`, `${id}1`, `read-${id}`, "Read", read),
    toolResult(`${id}3`, `${id}2`, `read-${id}`, "tick"),
    reply(`${id}4`, `${id}3`, "It ticks."),
  ];
  const main = [
    prompt("m1", null, "Check the clock twice"),
    toolCall("m2", "m1", "launch-a", "Agent", launch("a")),
    toolCall("m3", "m2", "launch-b", "Agent", launch("b")),
    toolResult("m4", "m3", "launch-b", "It ticks."),
    toolResult("m5", "m4", "launch-a", "It ticks."),
  ];
  const a = [
    userMessage("a1", null, "Ask another agent"),
    toolCall("a2", "a1", "launch-c", "Agent", launch("c")),
    toolResult("a3", "a2", "launch-c", "It ticks."),
    reply("a4", "a3", "It ticks."),
  ];

  let events: AgentEvent[];

  async function map(file: string, records: JsonObject[]) {
    const launchedByCallId = await readLaunchingCall(file);
    const mapLine = createTranscriptMapper(identifyTranscript(file), {
      repositoryPath: "/work/demo",
      launchedByCallId,
    });
    return storedLines(records, file).flatMap(mapLine);
  }

  beforeAll(async () => {
    for (const id of ["a", "b", "c"]) {
      await writeMeta(id, JSON.stringify({ toolUseId: `launch-${id}` }));
    }
    events = [
      ...(await map(mainFile(), main)),
      ...(await map(subagentFile("a"), a)),
      ...(await map(subagentFile("b"), readsClock("b"))),
      ...(await map(subagentFile("c"), readsClock("c"))),
    ];
  });

  /** From the event's own agent up to the main agent, following the launching calls. */
  function chain({ subagent }: AgentEvent): string[] {
    if (subagent === null) return ["main"];
    const launch = events.find(
      ({ type, callId }) => type === "tool.call.started" && callId === subagent.launchedByCallId,
    );
    return [subagent.id, ...(launch ? chain(launch) : ["unknown"])];
  }

  it("gives valid events that all lead back to the main agent", () => {
    for (const event of events) expect(agentEventSchema.parse(event)).toEqual(event);
    const chains = new Set(events.map((event) => chain(event).join(" < ")));
    expect([...chains]).toEqual(["main", "a < main", "b < main", "c < a < main"]);
  });

  it("tells the same call in two subagents apart", () => {
    const reads = events.filter(
      (event) => event.type === "tool.call.started" && event.payload.tool === "Read",
    );
    expect(reads.map(chain)).toEqual([
      ["b", "main"],
      ["c", "a", "main"],
    ]);
  });
});
