import { groupByRepository } from "@loopwatch/shared/group-by-repository";
import type { RepositorySessions } from "@loopwatch/shared/session-summary";
import { useEffect, useState } from "react";
import { type Connection, followSessionList, type SessionListMessage } from "./session-stream.ts";

export type LiveSessionList =
  | { status: "loading" }
  | { status: "failed" }
  | { status: "ready"; repositories: RepositorySessions[]; connection: Connection };

/** The session list, kept up to date. After a failure it loads as soon as the server answers. */
export function useLiveSessionList(): LiveSessionList {
  const [state, setState] = useState<LiveSessionList>({ status: "loading" });

  useEffect(
    () =>
      followSessionList({
        onMessage: (message) =>
          setState((now) => ({
            status: "ready",
            repositories: update(now.status === "ready" ? now.repositories : [], message),
            // A message can only arrive over an open connection.
            connection: "connected",
          })),
        onConnection: (connection) =>
          setState((now) => {
            if (now.status === "ready") return { ...now, connection };
            return connection === "connected" ? now : { status: "failed" };
          }),
      }),
    [],
  );

  return state;
}

/** Sessions that did not change stay the same objects, so that their rows are not rendered again. */
function update(known: RepositorySessions[], message: SessionListMessage): RepositorySessions[] {
  if (message.type === "all") return message.repositories;
  const sessions = new Map(
    known.flatMap(({ path, sessions }) =>
      sessions.map((summary) => [summary.id, { path, summary }] as const),
    ),
  );
  for (const session of message.sessions) sessions.set(session.summary.id, session);
  return groupByRepository(sessions.values());
}
