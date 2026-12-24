import type { CreateEventMapper, EventDraft } from "./event-mapper.ts";
import { relayedMessages } from "./project-message.ts";
import { promptText } from "./prompt.ts";
import { asString } from "./record.ts";

/**
 * Every session has one `session.started`. A fork repeats that of its parent, so it is marked as copied,
 * and has a `session.forked` where its own work starts. Without the first, a fork that only repeats
 * something could be left without events. A session that continues another one is like a fork of it.
 *
 * A resume is not recorded. Claude Code writes `cost-state` when it leaves a session, so activity
 * after that means it was resumed. A resume after a crash is missed.
 *
 * Claude Code repeats the session's name around each model request. Only a change gives an event, and none
 * before there is any activity, or a session with nothing but a name would be listed.
 */
export const createSessionMapper: CreateEventMapper = () => {
  let started = false;
  let copying = false;
  let left = false;
  const trackName = createNameTracker();

  return (record) => {
    if (record.subagentId !== null) return [];
    if (record.type === "cost-state") {
      left = true;
      return [];
    }
    if (record.type === "custom-title") {
      trackName.read(asString(asString(record.data.customTitle)?.trim()));
      return started ? trackName.changes(record.copiedByFork) : [];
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
      drafts.push(...trackName.changes(record.copiedByFork));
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

/** A fork repeats its parent's name. Its own is told apart from that, also when it is the same. */
function createNameTracker() {
  let name: string | null = null;
  let told: string | null = null;
  let toldIsCopied = false;

  return {
    read(next: string | null) {
      name = next;
    },
    changes(isCopied: boolean): EventDraft[] {
      if (isCopied !== toldIsCopied) {
        toldIsCopied = isCopied;
        told = null;
      }
      if (name === told) return [];
      told = name;
      return [{ type: "session.named", actor: "system", payload: { name } }];
    },
  };
}
