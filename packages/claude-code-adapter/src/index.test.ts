import { expect, it } from "vitest";
import { ADAPTER_SOURCE } from "./index.ts";

it("names its source", () => {
  expect(ADAPTER_SOURCE).toBe("claude-code");
});
