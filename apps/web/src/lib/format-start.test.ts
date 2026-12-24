import { expect, it } from "bun:test";
import { formatStart } from "./format-start.ts";

const now = new Date(2026, 11, 24, 0, 30);

it.each([
  ["the time today", new Date(2026, 11, 24, 0, 5), "00:05"],
  ["the day before today", new Date(2026, 11, 23, 23, 55), "23 Dec"],
  ["the year when it is another one", new Date(2025, 11, 24, 9, 0), "24 Dec 2025"],
])("shows %s", (_, startedAt, text) => {
  expect(formatStart(startedAt, now)).toBe(text);
});
