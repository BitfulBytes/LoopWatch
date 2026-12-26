import { type ReactNode, useContext } from "react";
import { Link } from "wouter";
import { Badge } from "@/components/ui/badge.tsx";
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbSeparator,
} from "@/components/ui/breadcrumb.tsx";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "@/components/ui/empty.tsx";
import { MockDataContext } from "../mock-data.ts";
import { repositoryName } from "../repository-name.ts";
import { SESSION_LIST_ROUTE } from "../routes.ts";
import { ColorModeButton } from "./ColorModeButton.tsx";
import { FileProblems } from "./FileProblems.tsx";

interface PageProps {
  title: string;
  /** Path of the repository the page is about, shown before the title. */
  repository?: string;
  /** Buttons for the whole page, at the end of the header. */
  actions?: ReactNode;
  children: ReactNode;
}

/** A page with a title in its header, after the way back to the start page. */
export function Page({ title, repository, actions, children }: PageProps) {
  return (
    <PageFrame
      documentTitle={`${title} · LoopWatch`}
      actions={actions}
      breadcrumbs={
        <>
          <BreadcrumbSeparator />
          {repository !== undefined && (
            <>
              <BreadcrumbItem className="flex-none max-md:hidden">
                <BreadcrumbLink render={<Link href={SESSION_LIST_ROUTE} />} title={repository}>
                  {repositoryName(repository)}
                </BreadcrumbLink>
              </BreadcrumbItem>
              <BreadcrumbSeparator className="max-md:hidden" />
            </>
          )}
          <BreadcrumbItem className="min-w-0">
            <h1 aria-current="page" className="truncate font-medium text-foreground">
              {title}
            </h1>
          </BreadcrumbItem>
        </>
      }
    >
      {children}
    </PageFrame>
  );
}

interface PageFrameProps {
  /** For the browser tab. */
  documentTitle: string;
  /** Where the page is, after the link to the start page. */
  breadcrumbs?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
}

/** The frame every page shares: the header, and a scrolling area below it. */
export function PageFrame({ documentTitle, breadcrumbs, actions, children }: PageFrameProps) {
  const mockData = useContext(MockDataContext);

  return (
    <div className="flex h-screen flex-col">
      <title>{documentTitle}</title>
      <header className="flex h-11 flex-none items-center justify-between gap-3 border-b px-5">
        <Breadcrumb className="min-w-0">
          <BreadcrumbList className="flex-nowrap">
            <BreadcrumbItem>
              <Link
                href={SESSION_LIST_ROUTE}
                className="-mx-2 flex items-center gap-2 px-2 py-3 font-semibold text-foreground transition-colors hover:text-primary"
              >
                <Logo />
                {/* Beside the name, a repository that is also called LoopWatch looks like a repetition. */}
                <span className={breadcrumbs ? "sr-only" : undefined}>LoopWatch</span>
              </Link>
            </BreadcrumbItem>
            {breadcrumbs}
          </BreadcrumbList>
        </Breadcrumb>
        <div className="flex flex-none items-center gap-2">
          {mockData && <Badge variant="secondary">Mock data</Badge>}
          {actions}
          <ColorModeButton />
        </div>
      </header>
      <FileProblems />
      <main className="min-h-0 flex-1 overflow-auto [overflow-anchor:none]">{children}</main>
    </div>
  );
}

interface PageMessageProps {
  title: string;
  /** What the user can do about it. */
  children?: ReactNode;
  /** A button that does it. */
  action?: ReactNode;
}

/** For a page that has nothing else to show. */
export function PageMessage({ title, children, action }: PageMessageProps) {
  return (
    <Empty role="status" className="h-full">
      <EmptyHeader>
        <EmptyTitle>{title}</EmptyTitle>
        {children && <EmptyDescription>{children}</EmptyDescription>}
      </EmptyHeader>
      {action && <EmptyContent>{action}</EmptyContent>}
    </Empty>
  );
}

function Logo() {
  return (
    <svg aria-hidden="true" width="18" height="18" viewBox="0 0 22 22" fill="none">
      <path
        d="M12.4 3.1A8 8 0 1 0 19 11"
        className="stroke-primary"
        strokeWidth="3.4"
        strokeLinecap="round"
      />
      <circle cx="17.3" cy="6.1" r="2.6" className="fill-logo-dot" />
    </svg>
  );
}
