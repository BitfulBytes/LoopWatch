import { describe, expect, it } from "bun:test";
import { parseVerdict } from "./verdict.ts";

const valid = {
  door: "two-way",
  reason: "Easy to revert",
  blastRadius: "The web page",
  problems: [{ kind: "bug", location: "a.ts:1", description: "Wrong" }],
};

describe("parseVerdict", () => {
  it("accepts a complete verdict", () => {
    expect(parseVerdict(JSON.stringify(valid))).toMatchObject({ door: "two-way" });
  });

  it.each([
    undefined,
    "",
    "null",
    "not json",
    "{}",
    JSON.stringify({ ...valid, door: "open" }),
    JSON.stringify({ ...valid, problems: undefined }),
    JSON.stringify({ ...valid, problems: [{ kind: "nit" }] }),
  ])("rejects %p", (text) => {
    expect(parseVerdict(text)).toBeNull();
  });
});
