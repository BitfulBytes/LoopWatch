import type { EventOf } from "./rows.ts";

type Json = EventOf<"tool.call.started">["payload"]["input"];

/** Tools answer with text, or with a list of blocks that hold it. */
export function outputText(output: Json): string {
  if (typeof output === "string") return output;
  if (output === null) return "";
  if (!Array.isArray(output)) return JSON.stringify(output);
  return output
    .map((block) => {
      const isText = typeof block === "object" && block !== null && "text" in block;
      return isText && typeof block.text === "string" ? block.text : JSON.stringify(block);
    })
    .join("\n");
}
