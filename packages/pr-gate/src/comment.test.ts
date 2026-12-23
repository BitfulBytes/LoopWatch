import { describe, expect, it } from "bun:test";
import { COMMENT_MARKER, renderComment } from "./comment.ts";
import type { Decision } from "./decision.ts";

const decision: Decision = {
  door: "one-way",
  ready: false,
  reasons: ["Ping @someone <!-- hidden -->\n# Heading"],
  problems: [],
  blastRadius: null,
};

describe("renderComment", () => {
  it("says that nothing merges in trial mode", () => {
    expect(renderComment(decision, "abc1234def", false)).toContain("Trial mode");
    expect(renderComment(decision, "abc1234def", true)).toContain("Waiting for approval");
  });

  it("makes reviewer text harmless", () => {
    const comment = renderComment(decision, "abc1234def", false);
    expect(comment).not.toContain("@someone");
    expect(comment.replace(COMMENT_MARKER, "")).not.toContain("<!--");
    expect(comment).not.toContain("\n# Heading");
  });
});
