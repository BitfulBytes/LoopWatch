import type { AgentEvent } from "./event.ts";
import type { RepositorySessions } from "./session-summary.ts";

/** Sessions read from files and held in memory. Both parts have the same sessions. */
export interface OpenedSessions {
  /** The session list. Repository with the newest session first. */
  repositories: RepositorySessions[];
  /** Each session's events by session ID, in any order. `toTimeline` sorts them. */
  events: ReadonlyMap<string, readonly AgentEvent[]>;
}
