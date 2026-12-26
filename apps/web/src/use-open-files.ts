import { useCallback } from "react";
import { useLocation, useRouter } from "wouter";
import { openFiles } from "./opened-files.ts";
import { SESSION_LIST_ROUTE, sessionPath } from "./routes.ts";

/**
 * Opens files and goes to what they gave: the session, or the list when there are several. Stays on the
 * page when they gave no new session, such as a subagent's file for a session that was open.
 */
export function useOpenFiles() {
  const [, navigate] = useLocation();
  const { base } = useRouter();
  return useCallback(
    async (files: readonly File[]) => {
      const ids = await openFiles(files);
      if (ids === null) return;
      const [first, ...others] = ids;
      const path =
        first === undefined || others.length > 0 ? SESSION_LIST_ROUTE : sessionPath(first);
      // Already there, for example after a refresh. Going again would lose the event in the address.
      if (window.location.pathname !== base + path) navigate(path);
    },
    [navigate, base],
  );
}
