import type { ListedSession } from "@loopwatch/shared/listed-session";
import type { RepositorySessions } from "@loopwatch/shared/session-summary";
import type { SessionStore } from "./session-store.ts";

/** The whole list comes first, also after a reconnect. Then only the sessions that changed. */
export type SessionListMessage =
  | { type: "all"; repositories: RepositorySessions[] }
  | { type: "changed"; sessions: ListedSession[] };

/** A summary is worked out from all events of its session, so a busy one is not sent more often. */
const SEND_INTERVAL_MS = 1000;

/** Sends the list and what changes in it, until `signal` aborts. */
export async function followSessionList(
  store: SessionStore,
  send: (message: SessionListMessage) => Promise<void>,
  signal: AbortSignal,
) {
  const changed = new Set<string>();
  let wake = () => {};
  const unsubscribe = store.subscribeAll((sessionId) => {
    changed.add(sessionId);
    wake();
  });
  signal.addEventListener("abort", () => wake());

  try {
    await send({ type: "all", repositories: store.listSessions() });

    while (!signal.aborted) {
      if (changed.size === 0) {
        await new Promise<void>((resolve) => {
          wake = resolve;
        });
        continue;
      }
      const sessions = [...changed].flatMap((sessionId) => store.listedSession(sessionId) ?? []);
      changed.clear();
      await send({ type: "changed", sessions });
      await Bun.sleep(SEND_INTERVAL_MS);
    }
  } finally {
    unsubscribe();
  }
}
