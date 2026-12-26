import { groupByRepository } from "@loopwatch/shared/group-by-repository";
import type { OpenedSessions } from "@loopwatch/shared/opened-sessions";
import { useSyncExternalStore } from "react";

const NONE: OpenedSessions = { repositories: [], events: new Map() };

/** Only in memory, so a refresh clears it. Replaced on every change, never modified. */
let opened = NONE;
const listeners = new Set<() => void>();

/** The sessions that are open now. */
export function useOpenedSessions(): OpenedSessions {
  return useSyncExternalStore(subscribe, () => opened);
}

/**
 * Adds sessions to the ones that are open. A session that is open already is replaced, unless the added
 * one has fewer events, because then it comes from an older copy of the file.
 */
export function addSessions(added: OpenedSessions) {
  const events = new Map(opened.events);
  const listed = new Map(listedSessions(opened));
  for (const [id, session] of listedSessions(added)) {
    const addedEvents = added.events.get(id) ?? [];
    if (addedEvents.length < (events.get(id)?.length ?? 0)) continue;
    events.set(id, addedEvents);
    listed.set(id, session);
  }
  replace({ repositories: groupByRepository(listed.values()), events });
}

export function clearSessions() {
  replace(NONE);
}

function listedSessions({ repositories }: OpenedSessions) {
  return repositories.flatMap(({ path, sessions }) =>
    sessions.map((summary) => [summary.id, { path, summary }] as const),
  );
}

function replace(next: OpenedSessions) {
  opened = next;
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
