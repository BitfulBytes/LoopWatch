import type { CreateEventMapper } from "./event-mapper.ts";
import { asCount, asObject } from "./record.ts";

/**
 * Claude Code made room in the context window. `compact_boundary` replaces the conversation by a
 * summary. `microcompact_boundary` only takes out old tool output, and says how much that saved.
 */
export const createCompactionMapper: CreateEventMapper = () => (record) => {
  if (record.type !== "system") return [];
  const { subtype } = record.data;
  if (subtype !== "compact_boundary" && subtype !== "microcompact_boundary") return [];

  const isWhole = subtype === "compact_boundary";
  const details = asObject(record.data[isWhole ? "compactMetadata" : "microcompactMetadata"]);
  const trigger = details?.trigger;
  const tokensBefore = asCount(details?.preTokens);
  const saved = asCount(details?.tokensSaved);
  const rest = tokensBefore === null || saved === null ? null : Math.max(0, tokensBefore - saved);
  return [
    {
      type: "context.compacted",
      actor: "system",
      payload: {
        removed: isWhole ? "conversation" : "tool-output",
        trigger: trigger === "auto" || trigger === "manual" ? trigger : null,
        tokensBefore,
        // Older versions do not say this about a whole conversation.
        tokensAfter: isWhole ? asCount(details?.postTokens) : rest,
        durationMs: asCount(details?.durationMs),
      },
    },
  ];
};
