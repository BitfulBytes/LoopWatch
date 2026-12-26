import { expect, it } from "bun:test";
import { readIdleAfterMs } from "./idle-after.ts";

it("reads the quiet period in minutes, and rejects what is not one", () => {
  expect(readIdleAfterMs()).toBe(600_000);
  expect(readIdleAfterMs("0.5")).toBe(30_000);
  for (const invalid of ["", "0", "-1", "soon"]) {
    expect(() => readIdleAfterMs(invalid)).toThrow("LOOPWATCH_IDLE_MINUTES");
  }
});
