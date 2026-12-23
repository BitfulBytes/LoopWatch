import { expect, it } from "bun:test";
import { formatDuration } from "./duration.ts";

it("formats a duration", () => {
  expect(formatDuration(5_000)).toBe("5s");
  expect(formatDuration(125_000)).toBe("2m 5s");
});
