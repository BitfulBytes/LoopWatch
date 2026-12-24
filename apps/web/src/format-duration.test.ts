import { expect, it } from "bun:test";
import { formatDuration } from "./format-duration.ts";

it.each([
  [0, "0s"],
  [200, "0.2s"],
  [14_200, "14.2s"],
  [59_999, "59.9s"],
  [60_000, "1m 00s"],
  [178_000, "2m 58s"],
  [3_900_000, "1h 05m"],
  [273_600_000, "3d 04h"],
])("formats %d ms as %s", (ms, text) => {
  expect(formatDuration(ms)).toBe(text);
});
