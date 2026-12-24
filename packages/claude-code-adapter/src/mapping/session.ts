import type { CreateEventMapper, EventDraft } from "./event-mapper.ts";
import { relayedMessages } from "./project-message.ts";
import { promptText } from "./prompt.ts";

/**
 * Every session has one `session.started`. A fork repeats that of its parent, so it is marked as copied,
 * and has a `session.forked` where its own work starts. Without the first, a fork that only repeats
 * something could be left without events. A session that continues another one is like a fork of it.
 *
 * A resume is not recorded. Claude Code writes `cost-state` when it leaves a session, so activity
 * after that means it was resumed. A resume after a crash is missed.
 */
export const createSessionMapper: CreateEventMapper = () => {
  let started = false;
  let copying = false;
  let left = false;

  return (record) => {
    if (record.subagentId !== null) return [];
    if (record.type === "cost-state") {
      left = true;
      return [];
    }
    const isActivity =
      record.type === "assistant" ||
      promptText(record) !== null ||
      relayedMessages(record).length > 0;
    if (!isActivity) return [];

    const drafts: EventDraft[] = [];
    if (!started) {
      started = true;
      drafts.push({ type: "session.started", actor: "system", payload: {} });
    }
    if (record.copiedByFork) {
      copying = true;
    } else if (copying) {
      copying = false;
      const payload = { parentSessionId: record.forkParentId };
      drafts.push({ type: "session.forked", actor: "system", payload });
    }
    if (left) {
      left = false;
      drafts.push({ type: "session.resumed", actor: "system", inferred: true, payload: {} });
    }
    return drafts;
  };
};
