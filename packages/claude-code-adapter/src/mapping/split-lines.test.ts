import { expect, it } from "bun:test";
import { splitLines } from "./split-lines.ts";

const from = { file: "session-1.jsonl", receivedAt: "2026-01-02T03:04:05.700Z" };

function split(content: string | number[]) {
  const bytes = typeof content === "string" ? new TextEncoder().encode(content) : content;
  return splitLines(new Uint8Array(bytes), from).map(({ offset, text }) => [offset, text]);
}

it("counts offsets in bytes", () => {
  expect(split("café\ntwo\n")).toEqual([
    [0, "café"],
    [6, "two"],
  ]);
});

it("leaves out Windows line endings, but counts them", () => {
  expect(split("one\r\ntwo\r\n")).toEqual([
    [0, "one"],
    [5, "two"],
  ]);
});

it("accepts a last line without a line ending", () => {
  expect(split("one\ntwo")).toEqual(split("one\ntwo\n"));
  expect(split("one\r\ntwo")).toEqual(split("one\r\ntwo\r\n"));
});

it("has no lines for an empty file", () => {
  expect(split("")).toEqual([]);
});

it("keeps empty lines, so that nothing in the file is skipped silently", () => {
  expect(split("one\n\ntwo\n")).toEqual([
    [0, "one"],
    [4, ""],
    [5, "two"],
  ]);
});

it("keeps the right offsets after bytes that are not text", () => {
  expect(split([0xff, 0x0a, 0x6f, 0x6b, 0x0a])).toEqual([
    [0, "\ufffd"],
    [2, "ok"],
  ]);
});

it("says where every line is from", () => {
  const bytes = new TextEncoder().encode("one\n");
  expect(splitLines(bytes, from)).toEqual([{ ...from, offset: 0, text: "one" }]);
});
