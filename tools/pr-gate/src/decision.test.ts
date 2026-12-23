import { describe, expect, it } from "bun:test";
import { decide } from "./decision.ts";
import type { Verdict } from "./verdict.ts";

const twoWay: Verdict = {
  door: "two-way",
  reason: "Only reads files",
  blastRadius: "The adapter",
  problems: [],
};
const input = { paths: ["apps/web/src/App.tsx"], body: "**Door:** two-way", verdict: twoWay };

describe("decide", () => {
  it("lets a change through when the rules, author and reviewer agree", () => {
    expect(decide(input)).toMatchObject({ door: "two-way", ready: true });
  });

  it("holds back a two-way door with problems", () => {
    const problems = [{ kind: "bug" as const, location: "a.ts:1", description: "Wrong" }];
    expect(decide({ ...input, verdict: { ...twoWay, problems } })).toMatchObject({
      door: "two-way",
      ready: false,
    });
  });

  it.each([
    ["a file rule matches", { paths: ["apps/web/src/App.tsx", "bun.lock"] }],
    ["the file list is incomplete", { paths: null }],
    ["the author says so", { body: "## Merge danger\n\n**Door:** One-way" }],
    ["the template was not filled in", { body: "**Door:** one-way or two-way" }],
    ["the reviewer says so", { verdict: { ...twoWay, door: "one-way" as const } }],
    ["the reviewer is unsure", { verdict: { ...twoWay, door: "unsure" as const } }],
    ["there is no review", { verdict: null }],
  ])("is one-way when %s", (_, change) => {
    expect(decide({ ...input, ...change })).toMatchObject({ door: "one-way", ready: false });
  });
});
