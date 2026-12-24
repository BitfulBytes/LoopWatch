import { expect, it } from "bun:test";
import { timeTicks } from "./format-time.ts";

const from = new Date(2026, 0, 1, 14, 8, 3).getTime();
const labels = (seconds: number) =>
  timeTicks({ from, to: from + seconds * 1000 }).map(({ label }) => label);

it("labels the start, and then round times", () => {
  expect(labels(240)).toEqual([
    "14:08:03",
    "14:08:30",
    "14:09:00",
    "14:09:30",
    "14:10:00",
    "14:10:30",
    "14:11:00",
    "14:11:30",
  ]);
});

it("leaves out what would overlap the first label or stick out", () => {
  expect(labels(570 * 2).at(1)).toBe("14:10");
});

it("keeps the number of labels small, also for a session of many weeks", () => {
  for (const seconds of [1, 90, 5000, 86_400, 60 * 86_400]) {
    expect(labels(seconds).length).toBeLessThanOrEqual(11);
  }
  expect(labels(60 * 86_400).at(1)).toBe("7 Jan");
});
