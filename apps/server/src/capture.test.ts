import { afterEach, beforeEach, describe, expect, it, type Mock, spyOn } from "bun:test";
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type { AgentEvent } from "@loopwatch/shared";
import { type Capture, captureTranscripts } from "./capture.ts";
import { type EventStore, openEventStore } from "./event-store.ts";
import { remapTranscripts } from "./remap.ts";
import { addRepository, removeRepository } from "./repositories.ts";
import { SqliteSessionStore } from "./sqlite-session-store.ts";

const SESSION = "session-1";

let temp: string;
let root: string;
let data: string;
let repo: string;
let file: string;
let events: EventStore;
let sessions: SqliteSessionStore;
let captures: Capture[];
let logged: Mock<typeof console.error>;

beforeEach(() => {
  temp = realpathSync(mkdtempSync(join(tmpdir(), "loopwatch-capture-")));
  root = join(temp, "claude", "projects");
  data = join(temp, "data");
  repo = createRepository("repo");
  file = join(root, "folder", `${SESSION}.jsonl`);
  captures = [];
  logged = spyOn(console, "error").mockImplementation(() => {});
  open();
  addRepository(data, repo);
});

afterEach(async () => {
  await Promise.all(captures.map((capture) => capture.stop()));
  events.close();
  logged.mockRestore();
  rmSync(temp, { recursive: true, force: true });
});

function open(folder = data) {
  events = openEventStore(folder);
  sessions = new SqliteSessionStore(events);
}

function createRepository(name: string): string {
  const folder = join(temp, name);
  mkdirSync(folder);
  Bun.spawnSync(["git", "-C", folder, "init", "--quiet"]);
  return folder;
}

async function start() {
  const capture = captureTranscripts({ dataFolder: data, events, sessions, root, rescanMs: 20 });
  captures.push(capture);
  await capture.caughtUp;
  return capture;
}

/** Stops LoopWatch, does something while it is closed, and starts it again. */
async function restart(whileClosed = () => {}) {
  await captures.at(-1)?.stop();
  events.close();
  whileClosed();
  open();
  return start();
}

async function until(condition: () => boolean) {
  const deadline = Date.now() + 3000;
  while (!condition()) {
    if (Date.now() > deadline) throw new Error("Timed out");
    await Bun.sleep(5);
  }
}

// Invented lines with only the fields that matter here.
const line = (uuid: string, message: object, cwd = repo) => ({
  uuid,
  cwd,
  timestamp: "2026-01-02T03:04:05.678Z",
  type: "user",
  message: { role: "user", ...message },
});
const prompt = (uuid: string, cwd?: string) => ({
  ...line(uuid, { content: `Prompt ${uuid}` }, cwd),
  promptId: uuid,
  turnPromptId: uuid,
  origin: { kind: "human" },
});
const call = (uuid: string) => ({
  ...line(uuid, {
    role: "assistant",
    model: "some-model",
    content: [{ type: "tool_use", id: `call-${uuid}`, name: "Grep", input: { pattern: uuid } }],
  }),
  type: "assistant",
});
const result = (uuid: string, callUuid: string, content: string) =>
  line(uuid, { content: [{ type: "tool_result", tool_use_id: `call-${callUuid}`, content }] });

function write(records: (object | string)[], to = file) {
  mkdirSync(dirname(to), { recursive: true });
  const text = records.map((record) =>
    typeof record === "string" ? record : JSON.stringify(record),
  );
  appendFileSync(to, text.map((entry) => `${entry}\n`).join(""));
}

const stored = (session = SESSION) =>
  events.eventsOf(session, { limit: 100_000 }).map(({ event }) => event);
const ids = () => stored().map(({ id }) => id);
const prompts = (session = SESSION) =>
  stored(session).flatMap((event) =>
    event.type === "prompt.submitted" ? [event.payload.text.replace("Prompt ", "")] : [],
  );

/** What a single run that is never interrupted stores, without the times of reading. */
async function uninterrupted() {
  const before = events;
  open(join(temp, "other-data"));
  addRepository(join(temp, "other-data"), repo);
  const capture = captureTranscripts({
    dataFolder: join(temp, "other-data"),
    events,
    sessions,
    root,
  });
  await capture.caughtUp;
  await capture.stop();
  const all = withoutTimes();
  events.close();
  events = before;
  return all;
}
const withoutTimes = () => stored().map(({ receivedAt, ...event }) => event);

describe("capture", () => {
  it("stores what is there and what follows, and tells live streams", async () => {
    write([prompt("a")]);
    await start();
    expect(prompts()).toEqual(["a"]);
    expect(stored()[0]?.repository.path).toBe(repo);

    let notified = 0;
    sessions.subscribe(SESSION, () => notified++);
    write([prompt("b")]);
    await until(() => prompts().length === 2);
    expect(notified).toBe(1);
  });

  it("stores the full text of a cut output, and keeps it when the line is read again", async () => {
    const outputs = join(root, "folder", SESSION, "tool-results");
    const saved = join(outputs, "1.txt");
    mkdirSync(outputs, { recursive: true });
    writeFileSync(saved, "everything");
    const cut = `<persisted-output>\nOutput too large. Full output saved to: ${saved}\n\nPreview`;
    write([prompt("a"), call("b"), result("c", "b", cut), prompt("d")]);
    await start();
    expect(events.linesOf(file)[2]?.fullOutput).toBe("everything");
    const before = stored();
    expect(before).toContainEqual(
      expect.objectContaining({ payload: expect.objectContaining({ output: "everything" }) }),
    );

    // Cut short, so it is read again from the start, after the output was deleted.
    await restart(() => {
      rmSync(saved);
      writeFileSync(file, "");
      write([prompt("a"), call("b"), result("c", "b", cut)]);
    });
    expect(events.transcript(file)?.nextOffset).toBe(Bun.file(file).size);
    expect(stored()).toEqual(before);
  });

  it("links a subagent to its call, also in events stored before the call was known", async () => {
    const subagent = join(root, "folder", SESSION, "subagents", "agent-1.jsonl");
    const meta = subagent.replace(".jsonl", ".meta.json");
    const calls = () =>
      stored().flatMap(({ subagent }) => (subagent ? [subagent.launchedByCallId] : []));
    write([prompt("a")]);
    write([call("b")], subagent);
    writeFileSync(meta, '{"toolUs');
    await start();
    expect(calls()).toEqual([null]);

    writeFileSync(meta, JSON.stringify({ toolUseId: "call-1" }));
    write([result("c", "b", "found")], subagent);
    await until(() => calls().length === 2);
    expect(calls()).toEqual(["call-1", "call-1"]);

    await restart(() => {
      rmSync(meta);
      write([call("d")], subagent);
    });
    expect(calls()).toEqual(["call-1", "call-1", "call-1"]);
  });

  it("turns lines that cannot be read into warnings and continues", async () => {
    write([prompt("a"), '{"cut', "", "nul \0 and \ud800", prompt("b")]);
    await start();
    expect(prompts()).toEqual(["a", "b"]);
    const warnings = stored().filter(({ type }) => type === "collector.warning");
    expect(warnings).toMatchObject(Array(3).fill({ payload: { code: "unreadable-line" } }));
    expect(events.linesOf(file)).toHaveLength(5);
  });

  it("tries a batch again when it could not be stored", async () => {
    const ingest = spyOn(sessions, "ingest").mockImplementationOnce(() => {
      throw new Error("Disk is full");
    });
    write([prompt("a"), call("b"), result("c", "b", "found")]);
    await start();
    await until(() => ingest.mock.calls.length === 2);
    expect(withoutTimes()).toEqual(await uninterrupted());
    expect(logged).toHaveBeenCalledTimes(1);
  });
});

describe("restarts", () => {
  const records = () => [
    prompt("a"),
    call("b"),
    call("c"),
    result("d", "c", "second"),
    { type: "cost-state" },
    result("e", "b", "first"),
    prompt("f"),
  ];

  it("stores what was written while LoopWatch was closed, once", async () => {
    write(records().slice(0, 3));
    await start();
    await restart(() => write(records().slice(3)));
    expect(withoutTimes()).toEqual(await uninterrupted());
    expect(new Set(ids()).size).toBe(ids().length);
  });

  it("gives the same events when it restarts after every line", async () => {
    await start();
    for (const record of records()) await restart(() => write([record]));
    expect(withoutTimes()).toEqual(await uninterrupted());
    expect(events.linesOf(file)).toHaveLength(records().length);
  });

  it("completes a result that was written before its request, also after a restart", async () => {
    const request = line("b", {
      role: "assistant",
      content: [{ type: "tool_use", id: "call-b", name: "Bash", input: { command: "ls" } }],
    });
    const early = [prompt("a"), result("c", "b", "found"), { ...request, type: "assistant" }];
    await start();
    for (const record of early) await restart(() => write([record]));

    const completed = () => stored().filter(({ type }) => type.endsWith(".completed"));
    expect(completed()).toMatchObject([
      { type: "tool.call.completed", payload: { output: "found", durationMs: 0 } },
      { type: "command.completed", payload: { output: "found", durationMs: 0 } },
    ]);
    const before = withoutTimes();
    expect(before).toEqual(await uninterrupted());
    expect(remapTranscripts(events, data).events).toBe(before.length);
    expect(withoutTimes()).toEqual(before);

    // Read again from the start, without the request. What is known by then is kept.
    await restart(() => {
      writeFileSync(file, "");
      write(early.slice(0, 2));
    });
    expect(withoutTimes()).toEqual(before);
  });

  it("loses and repeats nothing when the server is killed while storing", async () => {
    events.close();
    const count = 6000;
    const uuids = Array.from({ length: count }, (_, n) => `p${n}`);
    // Long enough for many batches.
    write(uuids.map((uuid) => ({ ...prompt(uuid), padding: "x".repeat(2000) })));
    const home = join(temp, "home");
    mkdirSync(home);
    addRepository(join(home, ".loopwatch"), repo);
    const env = {
      ...process.env,
      HOME: home,
      CLAUDE_CONFIG_DIR: join(temp, "claude"),
      LOOPWATCH_PORT: "0",
      LOOPWATCH_FIXTURES: "",
    };
    const run = () =>
      Bun.spawn(["bun", join(import.meta.dir, "main.ts")], { env, stdout: "ignore" });

    open(join(home, ".loopwatch"));
    const first = run();
    await until(() => prompts().length > 0);
    first.kill("SIGKILL");
    await first.exited;
    const offset = events.transcript(file)?.nextOffset ?? 0;
    const lines = events.linesOf(file);
    expect(lines.length).toBeLessThan(count);
    expect(offset).toBe(lines.reduce((sum, { text }) => sum + Buffer.byteLength(text) + 1, 0));
    expect(prompts()).toEqual(uuids.slice(0, lines.length));

    const second = run();
    try {
      await until(() => events.transcript(file)?.nextOffset === Bun.file(file).size);
    } finally {
      second.kill("SIGKILL");
      await second.exited;
    }
    expect(events.linesOf(file)).toHaveLength(count);
    expect(prompts()).toEqual(uuids);
  }, 20_000);
});

describe("a session that continues another one", () => {
  const NEXT = "session-2";
  const nextFile = () => join(root, "folder", `${NEXT}.jsonl`);
  const at = (record: object, second: number) => ({
    ...record,
    timestamp: new Date(Date.UTC(2026, 0, 2, 3, 4, second)).toISOString(),
  });
  const shared = () => [
    at(prompt("a"), 1),
    at(call("b"), 2),
    at(result("c", "b", "found"), 3),
    at(prompt("d"), 4),
  ];
  /** Without interruptions, which are inferred because these lines do not name the one before. */
  const outline = (session: string) =>
    stored(session)
      .toSorted((a, b) => a.sequence - b.sequence)
      .filter(({ type }) =>
        ["session.started", "session.forked", "prompt.submitted"].includes(type),
      )
      .map(
        ({ type, id, copiedByFork }) =>
          `${type} ${id.split(":")[1]}${copiedByFork ? " (copied)" : ""}`,
      );
  const original = ["session.started a", "prompt.submitted a", "prompt.submitted d"];
  const continued = [
    "session.started a (copied)",
    "prompt.submitted a (copied)",
    "prompt.submitted d (copied)",
    "session.forked n",
    "prompt.submitted n",
  ];
  const parents = (session: string) =>
    stored(session).flatMap((event) =>
      event.type === "session.forked" ? [event.payload.parentSessionId] : [],
    );

  function expectLinked() {
    expect(outline(SESSION)).toEqual(original);
    expect(outline(NEXT)).toEqual(continued);
    expect(parents(NEXT)).toEqual([SESSION]);
    const calls = stored(NEXT).filter(({ callId }) => callId !== null);
    expect(calls.length).toBeGreaterThan(0);
    expect(calls.every(({ copiedByFork }) => copiedByFork)).toBe(true);
  }

  it.each([
    [SESSION, NEXT],
    [NEXT, SESSION],
  ])("is linked to it, whichever is read first (%s)", async (first) => {
    const files = [
      [SESSION, shared()],
      [NEXT, [...shared(), at(prompt("n"), 9)]],
    ] as const;
    const writeFiles = (match: boolean) => {
      for (const [session, records] of files) {
        if ((session === first) === match) {
          write([...records], join(root, "folder", `${session}.jsonl`));
        }
      }
    };
    writeFiles(true);
    await start();
    await restart(() => writeFiles(false));
    expectLinked();

    const before = [stored(SESSION), stored(NEXT)];
    expect(remapTranscripts(events, data).failed).toEqual([]);
    const byId = (list: AgentEvent[]) => list.toSorted((a, b) => a.id.localeCompare(b.id));
    expect([stored(SESSION), stored(NEXT)].map(byId)).toEqual(before.map(byId));
  });

  it("is linked while both are being written, line by line", async () => {
    write(shared());
    await start();
    let notified = 0;
    sessions.subscribe(NEXT, () => notified++);
    for (const record of [...shared(), at(prompt("n"), 9)]) {
      write([record], nextFile());
      await until(() => events.transcript(nextFile())?.nextOffset === Bun.file(nextFile()).size);
    }
    expectLinked();
    expect(notified).toBeGreaterThan(0);

    // The old one can go on. What says that it was continued can come late.
    write([{ type: "continued-in", sessionId: SESSION, continuedInSessionId: NEXT }]);
    write([at(prompt("e"), 12)]);
    await until(() => prompts().includes("e"));
    expect(outline(SESSION)).toEqual([...original, "prompt.submitted e"]);
    expect(outline(NEXT)).toEqual(continued);
  });

  it("gets the right direction when the original's own work is stored last", async () => {
    // Until then, the two hold the same.
    write(shared(), nextFile());
    await start();
    write(shared());
    await until(() => stored(SESSION).length > 0);
    expect(outline(SESSION).every((entry) => entry.endsWith("(copied)"))).toBe(true);

    await restart(() => write([at(prompt("n"), 9)], nextFile()));
    expectLinked();
  });

  it("stays in the list when it only repeats something that is not a prompt", async () => {
    const reply = at({ ...line("r", { content: [] }), type: "assistant" }, 2);
    write([at(prompt("a"), 1), reply]);
    write([reply], nextFile());
    await start();
    expect(stored(NEXT)).toMatchObject([{ type: "session.started", copiedByFork: true }]);
    const listed = sessions.listSessions().flatMap((repository) => repository.sessions);
    expect(listed.map(({ id }) => id).toSorted()).toEqual([SESSION, NEXT]);
  });

  it("names the session that it continues directly, in a chain", async () => {
    write(shared());
    const second = [...shared(), at(prompt("n"), 9)];
    write(second, nextFile());
    write([...second, at(prompt("o"), 12)], join(root, "folder", "session-3.jsonl"));
    await start();
    expectLinked();
    expect(parents("session-3")).toEqual([NEXT]);
    expect(outline("session-3").filter((entry) => !entry.endsWith("(copied)"))).toEqual([
      "session.forked o",
      "prompt.submitted o",
    ]);
  });

  it("does not repeat a subagent that it only links to, or the part from before", async () => {
    const folder = (session: string) => join(root, "folder", session, "subagents");
    const agent = (session: string, id: string) => join(folder(session), `agent-${id}.jsonl`);
    write(shared());
    write([at(call("s"), 2)], agent(SESSION, "linked"));
    write([at(call("t"), 2)], agent(SESSION, "moved"));
    write([...shared(), at(prompt("n"), 9)], nextFile());
    write([at(call("t"), 2), at(result("u", "t", "done"), 10)], agent(NEXT, "moved"));
    symlinkSync(agent(SESSION, "linked"), agent(NEXT, "linked"));
    await start();

    const own = (session: string) =>
      stored(session).flatMap(({ subagent, copiedByFork, type }) =>
        subagent && !copiedByFork ? [`${subagent.id} ${type}`] : [],
      );
    expect(own(SESSION).toSorted()).toEqual([
      "linked tool.call.started",
      "moved tool.call.started",
    ]);
    expect(own(NEXT)).toEqual(["moved tool.call.completed"]);
  });

  it("leaves both as they are when the comparison cannot be stored", async () => {
    write(shared());
    await start();
    spyOn(events, "replaceEvents").mockImplementation(() => {
      throw new Error("Invalid event");
    });
    write([...shared(), at(prompt("n"), 9)], nextFile());
    await until(() => prompts(NEXT).length === 3);
    expect(outline(SESSION)).toEqual(original);
    expect(logged).toHaveBeenCalledTimes(1);
  });
});

describe("which sessions are stored", () => {
  it("ignores repositories that were not chosen", async () => {
    write([prompt("a", createRepository("private"))]);
    await start();
    expect(events.transcripts()).toEqual([]);
  });

  it("stores all of a session that started above the repository, once it is inside", async () => {
    const subagent = join(root, "folder", SESSION, "subagents", "agent-1.jsonl");
    write([{ type: "mode" }, prompt("a", temp)]);
    write([prompt("s", temp)], subagent);
    await start();
    expect(events.transcripts()).toEqual([]);

    write([prompt("b")]);
    // The two files can be read in either order.
    await until(() => prompts().length === 2 && events.transcript(subagent) !== null);
    expect(prompts()).toEqual(["a", "b"]);
    expect(stored().every(({ repository }) => repository.path === repo)).toBe(true);
  });

  it("never stores a session that started in another repository, also when it moves", async () => {
    write([prompt("a", createRepository("private")), prompt("b")]);
    await start();
    write([prompt("c")]);
    await Bun.sleep(60);
    expect(events.transcripts()).toEqual([]);
  });

  it("keeps a session with its first repository when it moves out, also after a restart", async () => {
    write([prompt("a"), prompt("b", temp)]);
    await start();
    await restart(() => write([prompt("c", createRepository("private"))]));
    expect(prompts()).toEqual(["a", "b", "c"]);
  });

  it("notices repositories that are added and removed while it runs", async () => {
    const later = createRepository("later");
    const other = join(root, "folder", "session-2.jsonl");
    write([prompt("a", later)], other);
    await start();
    expect(events.transcripts()).toEqual([]);

    addRepository(data, later);
    await until(() => prompts("session-2").length === 1);
    removeRepository(data, later);
    await Bun.sleep(60);
    write([prompt("b", later)], other);
    await Bun.sleep(60);
    expect(prompts("session-2")).toEqual(["a"]);

    addRepository(data, later);
    await until(() => prompts("session-2").length === 2);
  });
});

describe("mapping again", () => {
  /** Makes the stored events look like those of an older mapper. */
  function pretendOldMapper() {
    const lines = events.linesOf(file);
    const old = stored().flatMap((event): AgentEvent[] => {
      if (event.type === "prompt.submitted") return [{ ...event, payload: { text: "wrong" } }];
      return event.type === "session.started" ? [] : [event];
    });
    events.replaceEvents(lines, old);
  }

  it("gives the events of the current mapper, once each, from stored data alone", async () => {
    write([prompt("a"), "{", call("b"), result("c", "b", "found")]);
    await start();
    const before = stored();
    pretendOldMapper();
    expect(stored()).not.toEqual(before);
    await captures[0]?.stop();
    rmSync(root, { recursive: true });
    rmSync(repo, { recursive: true });

    for (const _ of [1, 2]) {
      expect(remapTranscripts(events, data)).toEqual({
        transcripts: 1,
        events: before.length,
        failed: [],
      });
      expect(stored()).toEqual(before);
    }
  });

  it("lets the follower continue afterwards", async () => {
    write([prompt("a"), call("b")]);
    await start();
    remapTranscripts(events, data);
    write([result("c", "b", "found")]);
    await until(() => stored().some(({ type }) => type === "tool.call.completed"));
    expect(withoutTimes()).toEqual(await uninterrupted());
  });

  it("maps both versions of a replaced transcript, each from its own first line", async () => {
    write([prompt("a"), call("b"), result("c", "b", "old"), prompt("old")]);
    await start();
    await restart(() => {
      rmSync(file);
      write([prompt("a"), prompt("n")]);
    });
    const byId = () => stored().toSorted((a, b) => a.id.localeCompare(b.id));
    const before = byId();
    expect(events.transcripts()).toHaveLength(2);
    expect(prompts().toSorted()).toEqual(["a", "n", "old"]);

    expect(remapTranscripts(events, data).failed).toEqual([]);
    expect(byId()).toEqual(before);
  });

  it("leaves a transcript as it was when it cannot be mapped", async () => {
    write([prompt("a")]);
    await start();
    const before = events.eventsOf(SESSION);
    spyOn(events, "replaceEvents").mockImplementationOnce(() => {
      throw new Error("Invalid event");
    });
    expect(remapTranscripts(events, data)).toEqual({
      transcripts: 0,
      events: 0,
      failed: [{ file, error: "Invalid event" }],
    });
    expect(events.eventsOf(SESSION)).toEqual(before);
  });
});

it.each(["1", "empty"])("does not store or follow anything with mock data %p", async (fixtures) => {
  write([prompt("a")]);
  const home = join(temp, "home");
  mkdirSync(home);
  const env = {
    ...process.env,
    HOME: home,
    CLAUDE_CONFIG_DIR: join(temp, "claude"),
    LOOPWATCH_PORT: "0",
    LOOPWATCH_FIXTURES: fixtures,
  };
  const server = Bun.spawn(["bun", join(import.meta.dir, "main.ts")], { env, stdout: "pipe" });
  const { value } = await server.stdout.getReader().read();
  server.kill();
  await server.exited;
  expect(new TextDecoder().decode(value)).toContain("with mock data");
  expect(existsSync(join(home, ".loopwatch"))).toBe(false);
});
