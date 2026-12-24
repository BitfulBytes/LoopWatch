import type { TranscriptRecord } from "./record.ts";
import { toolResults, toolUses } from "./tool-call.ts";

interface EarlyResult<Line> {
  callId: string;
  line: Line;
  record: TranscriptRecord;
}

/**
 * Claude Code sometimes writes a tool result a few lines before the request it answers. Pass every
 * record in order. This gives the earlier results that the record has the request for.
 */
export function createEarlyResultTracker<Line>() {
  const requested = new Set<string>();
  const waiting = new Map<string, EarlyResult<Line>>();

  return (line: Line, record: TranscriptRecord): EarlyResult<Line>[] => {
    for (const { callId } of toolResults(record)) {
      if (!requested.has(callId)) waiting.set(callId, { callId, line, record });
    }
    if (record.type !== "assistant") return [];
    return toolUses(record).flatMap(({ callId }) => {
      requested.add(callId);
      const early = waiting.get(callId);
      waiting.delete(callId);
      return early ?? [];
    });
  };
}
