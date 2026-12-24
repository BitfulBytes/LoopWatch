import type { InferResponseType } from "hono/client";
import { useEffect, useState } from "react";
import { api } from "./api.ts";

export type Repository = InferResponseType<typeof api.sessions.$get>["repositories"][number];
export type SessionSummary = Repository["sessions"][number];

export type SessionList =
  { status: "loading" } | { status: "failed" } | { status: "ready"; repositories: Repository[] };

/** Reads the list once. The page with the list follows it live, with `useLiveSessionList`. */
export function useSessionList(): SessionList {
  const [state, setState] = useState<SessionList>({ status: "loading" });

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;

    async function load() {
      const response = await api.sessions.$get({}, { init: { signal } });
      if (!response.ok) throw new Error("Could not read the sessions");
      const { repositories } = await response.json();
      if (!signal.aborted) setState({ status: "ready", repositories });
    }

    load().catch(() => {
      if (!signal.aborted) setState({ status: "failed" });
    });
    return () => controller.abort();
  }, []);

  return state;
}
