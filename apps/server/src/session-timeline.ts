import type { AgentEvent } from "@loopwatch/shared";

export interface TimelineEntry {
  event: AgentEvent;
  /** Milliseconds since 1970. Null when no time is known for it or for anything before it. */
  at: number | null;
}

/**
 * The events in the order they happened, whatever order they were stored in. An event without a time
 * goes right after the one before it in the same transcript.
 */
export function toTimeline(events: readonly AgentEvent[]): TimelineEntry[] {
  const transcripts = Map.groupBy(events, (event) => event.subagent?.id ?? null);
  return [...transcripts.values()]
    .flatMap((transcript) => {
      let at: number | null = null;
      return transcript
        .toSorted((a, b) => a.sequence - b.sequence)
        .map((event) => {
          if (event.occurredAt !== null) at = Date.parse(event.occurredAt);
          return { event, at };
        });
    })
    .sort(
      (a, b) =>
        (a.at ?? 0) - (b.at ?? 0) ||
        // `sequence` only says something within one transcript.
        (a.event.subagent?.id ?? "").localeCompare(b.event.subagent?.id ?? "") ||
        a.event.sequence - b.event.sequence,
    );
}
