import { expect, it } from "bun:test";
import { ADAPTER_SOURCE } from "./index.ts";

it("names its source", () => {
  expect(ADAPTER_SOURCE).toBe("claude-code");
});
