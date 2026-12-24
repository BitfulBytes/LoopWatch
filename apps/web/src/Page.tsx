import { type ReactNode, useContext } from "react";
import { Link } from "wouter";
import { MockDataContext } from "./mock-data.ts";
import { repositoryName } from "./repository-name.ts";
import { SESSION_LIST_ROUTE } from "./routes.ts";

interface PageProps {
  title: string;
  /** Path of the repository the page is about, shown before the title. */
  repository?: string;
  children: ReactNode;
}

/** The frame every page shares: the header with where you are, and a scrolling area below it. */
export function Page({ title, repository, children }: PageProps) {
  const mockData = useContext(MockDataContext);

  return (
    <div className="flex h-screen flex-col">
      <title>{`${title} · LoopWatch`}</title>
      <header className="flex min-h-11 flex-none items-center gap-[9px] border-line border-b px-5">
        <Link
          href={SESSION_LIST_ROUTE}
          className="flex min-h-[43px] items-center gap-2 font-semibold hover:text-accent"
        >
          <Logo />
          LoopWatch
        </Link>
        <Chevron />
        {repository !== undefined && (
          <nav aria-label="Breadcrumb" className="flex flex-none items-center gap-[9px]">
            <Link
              href={SESSION_LIST_ROUTE}
              title={repository}
              className="text-muted hover:text-accent"
            >
              {repositoryName(repository)}
            </Link>
            <Chevron />
          </nav>
        )}
        <h1 className="min-w-0 truncate font-medium">{title}</h1>
        {mockData && <span className="ml-auto flex-none text-muted">Mock data</span>}
      </header>
      <main className="min-h-0 flex-1 overflow-auto">{children}</main>
    </div>
  );
}

/** For a page that has nothing else to show, such as while loading. */
export function PageMessage({ children }: { children: ReactNode }) {
  return (
    <p role="status" className="px-5 py-3 text-muted">
      {children}
    </p>
  );
}

function Logo() {
  return (
    <svg aria-hidden="true" width="18" height="18" viewBox="0 0 22 22" fill="none">
      <path
        d="M12.4 3.1A8 8 0 1 0 19 11"
        className="stroke-accent"
        strokeWidth="3.4"
        strokeLinecap="round"
      />
      <circle cx="17.3" cy="6.1" r="2.6" className="fill-signal" />
    </svg>
  );
}

function Chevron() {
  return (
    <svg
      aria-hidden="true"
      width="8"
      height="12"
      viewBox="0 0 8 12"
      fill="none"
      className="flex-none stroke-faint"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M2.5 2.5L6 6l-3.5 3.5" />
    </svg>
  );
}
