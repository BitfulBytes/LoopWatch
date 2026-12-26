interface Listed<Summary> {
  /** Root of the session's repository. */
  path: string;
  summary: Summary;
}

interface Started {
  startedAt: string | null;
}

/**
 * Groups summaries by repository, the one with the newest session first. The server lists sessions with
 * it, and the web app uses it to put added sessions in the same order.
 */
export function groupByRepository<Summary extends Started>(
  sessions: Iterable<Listed<Summary>>,
): { path: string; sessions: Summary[] }[] {
  const byRepository = new Map<string, Summary[]>();
  for (const { path, summary } of sessions) {
    const summaries = byRepository.get(path) ?? [];
    summaries.push(summary);
    byRepository.set(path, summaries);
  }
  return [...byRepository]
    .map(([path, summaries]) => ({ path, sessions: summaries.sort(newestFirst) }))
    .sort((a, b) => newestFirst(a.sessions[0], b.sessions[0]));
}

/** Sessions without a known start go last. */
function newestFirst(a: Started | undefined, b: Started | undefined) {
  return (b?.startedAt ?? "").localeCompare(a?.startedAt ?? "");
}
