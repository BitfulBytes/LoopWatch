import { describe, expect, it } from "bun:test";
import schema from "../verdict.schema.json";
import { DOORS, KINDS, parseVerdict } from "./verdict.ts";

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
    JSON.stringify({ ...valid, reason: "" }),
    JSON.stringify({ ...valid, problems: undefined }),
    JSON.stringify({ ...valid, problems: [{ kind: "nit" }] }),
  ])("rejects %p", (text) => {
    expect(parseVerdict(text)).toBeNull();
  });

  it("matches the schema that Claude Code enforces", () => {
    const { properties, required } = schema;
    const problem = properties.problems.items;
    expect(properties.door.enum).toEqual(DOORS);
    expect(problem.properties.kind.enum).toEqual(KINDS);
    expect(required.toSorted()).toEqual(Object.keys(valid).toSorted());
    expect(problem.required).toEqual(Object.keys(valid.problems[0] ?? {}));
  });
});
