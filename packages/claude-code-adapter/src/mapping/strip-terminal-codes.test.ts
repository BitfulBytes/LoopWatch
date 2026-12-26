import { expect, it } from "bun:test";
import { stripTerminalCodes } from "./strip-terminal-codes.ts";

it.each([
  ["colours", "\u001b[1;38;5;208mUnknown\u001b[0m command", "Unknown command"],
  ["a cursor move", "\u001b[2K\u001b[?25lDone", "Done"],
  ["the one-character form", "\u009b31mred\u009b0m", "red"],
  ["a link", "\u001b]8;;https://example.com\u0007docs\u001b]8;;\u0007", "docs"],
  ["a link with the other end mark", "\u001b]8;;https://example.com\u001b\\docs", "docs"],
  ["a character set", "\u001b(Bplain", "plain"],
])("removes %s", (_, text, expected) => {
  expect(stripTerminalCodes(text)).toBe(expected);
});

it("keeps ordinary text, also when it looks like a code", () => {
  const text = "a[0] = b[1m]; café\n]8;;";
  expect(stripTerminalCodes(text)).toBe(text);
});
