import { describe, expect, it } from "bun:test";
import { isHealthResponse } from "./health.ts";

describe("isHealthResponse", () => {
  it("accepts an ok response", () => {
    expect(isHealthResponse({ status: "ok" })).toBe(true);
  });

  it.each([null, "ok", {}, { status: "down" }])("rejects %j", (value) => {
    expect(isHealthResponse(value)).toBe(false);
  });
});
