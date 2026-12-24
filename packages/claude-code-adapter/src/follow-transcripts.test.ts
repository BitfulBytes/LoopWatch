import { afterEach, beforeEach, expect, it } from "bun:test";
import { appendFile, mkdir, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { type Follower, type FollowOptions, followTranscripts } from "./follow-transcripts.ts";
import type { TranscriptLine } from "./read-lines.ts";

let dir: string;
let root: string;
let session: string;
let received: TranscriptLine[];
let errors: { error: unknown; path: string }[];
let followers: Follower[];

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "loopwatch-"));
  root = join(dir, "projects");
  session = join(root, "repo", "session.jsonl");
  received = [];
  errors = [];
  followers = [];
});

afterEach(async () => {
  await Promise.all(followers.map((follower) => follower.stop()));
  await rm(dir, { recursive: true, force: true });
});

function follow(options: Partial<FollowOptions> = {}) {
  const follower = followTranscripts({
    root,
    rescanMs: 20,
    onLines: (lines) => void received.push(...lines),
    onError: (error, path) => void errors.push({ error, path }),
    ...options,
  });
  followers.push(follower);
  return follower;
}

async function write(file: string, content: string | Uint8Array) {
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, content);
}

async function until(condition: () => boolean) {
  const deadline = Date.now() + 3000;
  while (!condition()) {
    if (Date.now() > deadline) throw new Error("Timed out");
    await Bun.sleep(5);
  }
}

const texts = () => received.map((line) => line.text);

it("reads what is already there, with file, offsets and receipt time", async () => {
  await write(session, '{"n":"é"}\n{"n":2}\n');
  const before = Date.now();
  await follow().caughtUp;

  expect(received).toMatchObject([
    { file: session, offset: 0, nextOffset: 11, text: '{"n":"é"}' },
    { file: session, offset: 11, nextOffset: 19, text: '{"n":2}' },
  ]);
  const receivedAt = Date.parse(received[0]?.receivedAt ?? "");
  expect(receivedAt).toBeGreaterThanOrEqual(before);
  expect(receivedAt).toBeLessThanOrEqual(Date.now());
});

it("follows a growing file through the watcher alone", async () => {
  await write(session, "one\n");
  await follow({ rescanMs: 60_000 }).caughtUp;
  await appendFile(session, "two\n");
  await until(() => received.length === 2);
  await appendFile(session, "three\nfour\n");
  await until(() => received.length === 4);

  expect(texts()).toEqual(["one", "two", "three", "four"]);
  expect(received.map((line) => line.offset)).toEqual([0, 4, 8, 14]);
});

it("holds back a half-written last line until it is complete", async () => {
  const bytes = Buffer.from("one\ncafé\n");
  const middleOfAccent = bytes.length - 2;
  await write(session, bytes.subarray(0, middleOfAccent));
  await follow().caughtUp;
  await Bun.sleep(60);
  expect(texts()).toEqual(["one"]);

  await appendFile(session, bytes.subarray(middleOfAccent));
  await until(() => received.length === 2);
  expect(received[1]).toMatchObject({ offset: 4, text: "café" });
});

it("picks up a new subagent file, and ignores other files beside it", async () => {
  await write(session, "main\n");
  await follow().caughtUp;
  const subagent = join(root, "repo", "session", "subagents", "agent-1.jsonl");
  await write(join(dirname(subagent), "agent-1.meta.json"), "{}\n");
  await write(subagent, "sub\n");
  await until(() => received.length === 2);
  await appendFile(subagent, "sub 2\n");
  await until(() => received.length === 3);

  expect(received.slice(1)).toMatchObject([
    { file: subagent, offset: 0, text: "sub" },
    { file: subagent, offset: 4, text: "sub 2" },
  ]);
});

it("passes malformed lines on and keeps the offsets right after them", async () => {
  const invalidUtf8 = Buffer.from([0xff, 0xfe, 0x0a]);
  await write(session, Buffer.concat([Buffer.from('{"cut\n\n'), invalidUtf8, Buffer.from("ok\n")]));
  await follow().caughtUp;

  expect(texts()).toEqual(['{"cut', "", "\ufffd\ufffd", "ok"]);
  expect(received.map((line) => line.offset)).toEqual([0, 6, 7, 10]);
  expect(errors).toEqual([]);
});

it("continues from a given offset", async () => {
  await write(session, "one\ntwo\nthree\n");
  await follow({ startOffset: (file) => (file === session ? 4 : undefined) }).caughtUp;
  expect(texts()).toEqual(["two", "three"]);
});

it("neither loses nor repeats lines written while it was stopped", async () => {
  await write(session, "one\ntw");
  const first = follow();
  await first.caughtUp;
  await first.stop();
  await appendFile(session, "o\nthree\n");
  await follow({ startOffset: () => received.at(-1)?.nextOffset }).caughtUp;
  expect(texts()).toEqual(["one", "two", "three"]);
});

it.each([
  ["past the end", 100],
  ["in the middle of a line", 2],
])("starts over when the offset is %s", async (_name, offset) => {
  await write(session, "one\ntwo\n");
  await follow({ startOffset: () => offset }).caughtUp;
  expect(texts()).toEqual(["one", "two"]);
});

it("reads a file again when it was cut short", async () => {
  await write(session, "one\ntwo\n");
  await follow().caughtUp;
  await writeFile(session, "new\n");
  await until(() => received.length === 3);
  expect(received[2]).toMatchObject({ offset: 0, text: "new" });
});

it("reads lines longer than one chunk", async () => {
  const long = "x".repeat(3 * 1024 * 1024);
  await write(session, `one\n${long}\ntwo\n`);
  await follow().caughtUp;
  expect(received.map((line) => line.text.length)).toEqual([3, long.length, 3]);
  expect(received[2]?.offset).toBe(4 + long.length + 1);
});

it("delivers the same lines again when they could not be handled", async () => {
  await write(session, "one\n");
  let attempts = 0;
  follow({
    onLines(lines) {
      attempts++;
      if (attempts === 1) throw new Error("Store is busy");
      received.push(...lines);
    },
  });
  await until(() => received.length === 1);
  expect(errors).toMatchObject([{ path: session, error: { message: "Store is busy" } }]);
});

it("waits for a transcript folder that does not exist yet", async () => {
  await follow().caughtUp;
  await write(session, "one\n");
  await until(() => received.length === 1);
  expect(errors).toEqual([]);
});

it("reports an unreadable transcript and still reads the others", async () => {
  const folder = join(root, "repo", "folder.jsonl");
  await mkdir(folder, { recursive: true });
  await write(session, "one\n");
  await follow().caughtUp;
  expect(texts()).toEqual(["one"]);
  expect(errors[0]?.path).toBe(folder);
});

it("leaves the transcript untouched", async () => {
  await write(session, "one\ntw");
  const before = await stat(session);
  await follow().caughtUp;
  const after = await stat(session);
  expect(await readFile(session, "utf8")).toBe("one\ntw");
  expect(after.mtimeMs).toBe(before.mtimeMs);
});

it("delivers nothing after it is stopped", async () => {
  await write(session, "one\n");
  const follower = follow();
  await follower.caughtUp;
  await follower.stop();
  await appendFile(session, "two\n");
  await Bun.sleep(60);
  expect(texts()).toEqual(["one"]);
});

it("asks for the start offset again after a restart, also from inside onLines", async () => {
  // More than one chunk, so that the restart happens in the middle of the file.
  const long = "x".repeat(1024 * 1024);
  await write(session, `one\n${long}\nthree\n`);
  let restarted = false;
  const follower = follow({
    onLines(lines) {
      if (restarted) return void received.push(...lines);
      restarted = true;
      follower.restart((file) => file === session);
    },
    startOffset: () => (restarted ? 4 : undefined),
  });
  await follower.caughtUp;
  expect(received.map((line) => line.offset)).toEqual([4, 4 + long.length + 1]);
});
