import type { AgentEvent } from "@loopwatch/shared";

/** Moves a session in time, so that its last event was received just now. */
export function endingNow(events: readonly AgentEvent[]): AgentEvent[] {
  const shift = Date.now() - Date.parse(events.at(-1)?.receivedAt ?? "");
  const move = (time: string) => new Date(Date.parse(time) + shift).toISOString();
  return events.map((event) => ({
    ...event,
    occurredAt: event.occurredAt && move(event.occurredAt),
    receivedAt: move(event.receivedAt),
  }));
}
