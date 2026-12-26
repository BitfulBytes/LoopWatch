import type { ListedSession } from "@loopwatch/shared/listed-session";
import {
  idleFrom,
  type RepositorySessions,
  type SessionSummary,
} from "@loopwatch/shared/session-summary";
import { IDLE_AFTER_MS } from "./idle-after.ts";
import type { SessionStore } from "./session-store.ts";

/** The whole list comes first, also after a reconnect. Then only the sessions that changed. */
export type SessionListMessage =
  | { type: "all"; repositories: RepositorySessions[] }
  | { type: "changed"; sessions: ListedSession[] };

/** A summary is worked out from all events of its session, so a busy one is not sent more often. */
const SEND_INTERVAL_MS = 1000;
/** Timers cannot wait longer than about 24 days, and fire at once instead. */
const MAX_WAIT_MS = 60 * 60 * 1000;

/** Sends the list and what changes in it, until `signal` aborts. Becoming idle is a change too. */
export async function followSessionList(
  store: SessionStore,
  send: (message: SessionListMessage) => Promise<void>,
  signal: AbortSignal,
) {
  const changed = new Set<string>();
  /** When each active session becomes idle. */
  const idleTimes = new Map<string, number>();
  let wake = () => {};
  const unsubscribe = store.subscribeAll((sessionId) => {
    changed.add(sessionId);
    wake();
  });
  signal.addEventListener("abort", () => wake());

  function noteIdleTime(summary: SessionSummary) {
    const time = idleFrom(summary, IDLE_AFTER_MS);
    if (time !== null) idleTimes.set(summary.id, time);
  }

  /** Resolves at the next change, or when the next session may have become idle. */
  function nextChange() {
    const delay = Math.min(...idleTimes.values(), Date.now() + MAX_WAIT_MS) - Date.now();
    return new Promise<void>((resolve) => {
      const timer = setTimeout(resolve, delay);
      wake = () => {
        clearTimeout(timer);
        resolve();
      };
    });
  }

  try {
    const repositories = store.listSessions();
    for (const { sessions } of repositories) sessions.forEach(noteIdleTime);
    await send({ type: "all", repositories });

    while (!signal.aborted) {
      for (const [sessionId, time] of idleTimes) {
        if (time <= Date.now()) changed.add(sessionId);
      }
      if (changed.size === 0) {
        await nextChange();
        continue;
      }
      const sessions = [...changed].flatMap((sessionId) => store.listedSession(sessionId) ?? []);
      for (const sessionId of changed) idleTimes.delete(sessionId);
      changed.clear();
      for (const { summary } of sessions) noteIdleTime(summary);
      await send({ type: "changed", sessions });
      await Bun.sleep(SEND_INTERVAL_MS);
    }
  } finally {
    unsubscribe();
  }
}
