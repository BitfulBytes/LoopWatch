import { expect, it } from "bun:test";
import { describeAttachments, promptTitle } from "./prompt.ts";

it("counts what was sent along by kind", () => {
  expect(describeAttachments({ text: "Hi" })).toBeNull();
  expect(describeAttachments({ text: "", attachments: ["image"] })).toBe("1 image");
  expect(describeAttachments({ text: "", attachments: ["image", "document", "image"] })).toBe(
    "2 images, 1 document",
  );
});

it("names a prompt by its attachments only when it has no text", () => {
  expect(promptTitle({ text: "What is this?", attachments: ["image"] })).toBe("What is this?");
  expect(promptTitle({ text: "", attachments: ["image"] })).toBe("1 image");
  expect(promptTitle({ text: "" })).toBe("");
});
