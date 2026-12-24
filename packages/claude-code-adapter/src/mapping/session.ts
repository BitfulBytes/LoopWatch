import type { CreateEventMapper, EventDraft } from "./event-mapper.ts";
import { promptText } from "./prompt.ts";

/**
 * Every session has one `session.started`, or one `session.forked` after the records it repeats from
 * its parent. A session that continues another one is like a fork of it.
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
    if (record.type !== "assistant" && promptText(record) === null) return [];

    const drafts: EventDraft[] = [];
    if (record.copiedByFork) {
      copying = true;
    } else if (copying) {
      copying = false;
      started = true;
      const payload = { parentSessionId: record.forkParentId };
      drafts.push({ type: "session.forked", actor: "system", payload });
    } else if (!started) {
      started = true;
      drafts.push({ type: "session.started", actor: "system", payload: {} });
    }
    if (left) {
      left = false;
      drafts.push({ type: "session.resumed", actor: "system", inferred: true, payload: {} });
    }
    return drafts;
  };
};
