import { Link } from "wouter";
import { Page, PageMessage } from "./Page.tsx";
import { repositoryName } from "./repository-name.ts";
import { sessionPath } from "./routes.ts";
import { type Repository, type SessionList, useSessionList } from "./use-session-list.ts";

export function SessionListPage() {
  return (
    <Page title="Sessions">
      <SessionListContent list={useSessionList()} />
    </Page>
  );
}

function SessionListContent({ list }: { list: SessionList }) {
  if (list.status === "loading") return <PageMessage title="Loading sessions…" />;
  if (list.status === "failed") {
    return (
      <PageMessage title="Could not load sessions">Is the LoopWatch server running?</PageMessage>
    );
  }
  if (list.repositories.length === 0) return <PageMessage title="No sessions yet" />;
  return list.repositories.map((repository) => (
    <RepositorySection key={repository.path} repository={repository} />
  ));
}

/** Placeholder rows: LW-22 adds status, outcome and timing. */
function RepositorySection({ repository: { path, sessions } }: { repository: Repository }) {
  return (
    <section aria-label={repositoryName(path)}>
      <div className="sticky top-0 flex h-8 items-center gap-2 bg-muted px-5">
        <h2 title={path} className="font-semibold">
          {repositoryName(path)}
        </h2>
        <span className="text-muted-foreground">{sessions.length}</span>
      </div>
      <ul>
        {sessions.map(({ id, firstPrompt }) => (
          <li key={id}>
            <Link
              href={sessionPath(id)}
              className="block truncate px-5 py-1.5 font-medium text-base hover:bg-accent hover:text-primary focus-visible:-outline-offset-2"
            >
              {firstPrompt ?? id}
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
