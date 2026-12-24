import type { AgentEvent, AgentEventOf } from "./event.ts";
import { promptTitle } from "./prompt.ts";
import { firstRequest, ownWork, type TimelineEntry, toTimeline } from "./timeline.ts";

const MAX_LENGTH = 80;

/**
 * What a session is called, everywhere it is shown. Null when nothing names it. The first of these that
 * is there:
 *
 * 1. The name it was given last, unless that was taken away again.
 * 2. The note it started with, when another agent started it. One message from the user can start several
 *    sessions, which all quote it, but each gets a note of its own.
 * 3. The first request.
 *
 * Takes the session's events in any order. A fork is not named by what it repeats from its parent, unless
 * it has nothing else.
 */
export function sessionTitle(events: readonly AgentEvent[]): string | null {
  const timeline = toTimeline(ownWork(events));
  const request = firstRequest(timeline);
  return (
    shorten(givenName(timeline)) ??
    shorten(startingNote(timeline)?.payload.text) ??
    shorten(request && promptTitle(request.payload))
  );
}

function givenName(timeline: readonly TimelineEntry[]): string | null {
  const last = timeline.findLast(({ event }) => event.type === "session.named")?.event;
  return last?.type === "session.named" ? last.payload.name : null;
}

/** Null when the user started the session, or when the note only came after the agent had begun. */
function startingNote(
  timeline: readonly TimelineEntry[],
): AgentEventOf<"message.relayed"> | undefined {
  for (const { event } of timeline) {
    if (event.type === "message.relayed" && event.payload.isNote) return event;
    if (
      event.type === "prompt.submitted" ||
      event.type === "assistant.message" ||
      event.type === "tool.call.started"
    ) {
      return undefined;
    }
  }
  return undefined;
}

/** The first line with text, cut between words when it is long. Null when there is no text. */
function shorten(text: string | null | undefined): string | null {
  const line = text?.trim().split(/\r?\n/, 1)[0]?.trim();
  if (!line) return null;
  const characters = [...line];
  if (characters.length <= MAX_LENGTH) return line;
  const cut = characters.slice(0, MAX_LENGTH - 1).join("");
  // A long word at the end, such as a link, is cut itself, or little would be left.
  const lastWord = /\s+\S{0,30}$/.exec(cut);
  return `${lastWord ? cut.slice(0, lastWord.index) : cut}…`;
}
