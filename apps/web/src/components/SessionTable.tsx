import type { RepositorySessions, SessionSummary } from "@loopwatch/shared/session-summary";
import { cn } from "cn";
import { memo, type ReactNode, useMemo } from "react";
import { Link } from "wouter";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table.tsx";
import { formatDuration } from "../lib/format-duration.ts";
import { formatDateAndTime, formatStart } from "../lib/format-start.ts";
import { useHighlightChanges } from "../lib/use-highlight-changes.ts";
import { repositoryName } from "../repository-name.ts";
import { sessionPath } from "../routes.ts";
import { RunStrip } from "./RunStrip.tsx";
import { SessionStatusIcon } from "./SessionStatusIcon.tsx";

const NUMBER = "px-3 py-0 text-right tabular-nums";

/** Every session, in one table so that the columns line up, with a sticky row per repository. */
export function SessionTable({ repositories }: { repositories: RepositorySessions[] }) {
  const names = repositories.map(({ path }) => repositoryName(path));
  // Nobody is asked in auto mode, so often there is nothing to show.
  const showWaited = repositories.some(({ sessions }) => sessions.some(hasWaited));
  useHighlightChanges(useMemo(() => versionsOf(repositories), [repositories]));

  return (
    // The page scrolls, not the table's own container, or the sticky rows would not stick.
    <div className="min-w-[1080px] [&>[data-slot=table-container]]:overflow-visible">
      <Table aria-label="Sessions" className="table-fixed">
        <TableHeader className="[&_tr]:border-0">
          <TableRow className="hover:bg-transparent">
            <ColumnHead className="w-[29%] pl-5">Session</ColumnHead>
            <ColumnHead className="w-[25%]">Outcome</ColumnHead>
            <ColumnHead className="w-[15%]">Run</ColumnHead>
            <ColumnHead className="w-[7%] text-right">
              <Swatch className="bg-failed" />
              Failed
            </ColumnHead>
            {showWaited && (
              <ColumnHead className="w-[8%] text-right">
                <Swatch className="bg-waited" />
                Waited
              </ColumnHead>
            )}
            <ColumnHead className="w-[7%] text-right">Duration</ColumnHead>
            <ColumnHead className="w-[9%] pr-5 text-right">Started</ColumnHead>
          </TableRow>
        </TableHeader>
        {repositories.map(({ path, sessions }) => {
          const name = repositoryName(path);
          const nameIsShared = names.filter((other) => other === name).length > 1;
          return (
            <TableBody key={path}>
              <TableRow className="border-0 hover:bg-transparent">
                <TableHead
                  scope="rowgroup"
                  colSpan={showWaited ? 7 : 6}
                  className="sticky top-[30px] z-10 h-8 bg-muted px-5"
                >
                  <div className="flex items-center gap-2">
                    <h2 title={path} className="font-semibold">
                      {name}
                    </h2>
                    {nameIsShared && (
                      <span className="font-normal text-muted-foreground">{path}</span>
                    )}
                    <span className="font-normal text-muted-foreground">{sessions.length}</span>
                  </div>
                </TableHead>
              </TableRow>
              {sessions.map((session) => (
                <SessionRow key={session.id} session={session} showWaited={showWaited} />
              ))}
            </TableBody>
          );
        })}
      </Table>
    </div>
  );
}

/** Without the numbers, which change all the time while a session works. */
function versionsOf(repositories: RepositorySessions[]): Map<string, string> {
  return new Map(
    repositories.flatMap(({ sessions }) =>
      sessions.map(({ id, title, outcome, outcomeReason }) => [
        id,
        JSON.stringify([title, outcome, outcomeReason]),
      ]),
    ),
  );
}

function hasWaited({ waitingMs }: SessionSummary): boolean {
  return waitingMs !== null && waitingMs > 0;
}

interface SessionRowProps {
  session: SessionSummary;
  showWaited: boolean;
}

/** Only rendered again when its session changed, because the list can change every second. */
const SessionRow = memo(function SessionRow({ session, showWaited }: SessionRowProps) {
  const { id, outcome, outcomeReason, outcomeDetail, title } = session;
  const { failedSteps, waitingMs, durationMs, startedAt, segments } = session;
  // On the row, because the link covers the cells. The outcome can be cut off, and the start is short.
  const tooltip = [
    outcomeDetail === null ? outcomeReason : `${outcomeReason} · ${outcomeDetail}`,
    startedAt !== null && `Started ${formatDateAndTime(new Date(startedAt))}`,
  ]
    .filter(Boolean)
    .join("\n");

  return (
    <TableRow id={id} title={tooltip} className="relative border-0 hover:bg-accent">
      <TableHead scope="row" className="h-[30px] pr-3 pl-5 text-base">
        <div className="flex items-center gap-2.5">
          <SessionStatusIcon outcome={outcome} />
          {/* Its ::after covers the row, so a click anywhere in the row opens the session. */}
          <Link
            href={sessionPath(id)}
            className="scroll-mt-16 truncate after:absolute after:inset-0 transition-colors hover:text-primary focus-visible:outline-none focus-visible:after:outline-2 focus-visible:after:outline-ring focus-visible:after:-outline-offset-2"
          >
            {title ?? id}
          </Link>
        </div>
      </TableHead>
      <TableCell className="truncate px-3 py-0">
        <span
          className={cn(
            outcome === "working" && "font-medium text-primary",
            outcome === "failed" && "font-medium text-failed-text",
          )}
        >
          {outcomeReason}
        </span>
        {outcomeDetail !== null && (
          <span className="text-muted-foreground"> · {outcomeDetail}</span>
        )}
      </TableCell>
      <TableCell className="px-3 py-0">
        {durationMs !== null && <RunStrip segments={segments} durationMs={durationMs} />}
      </TableCell>
      <TableCell className={NUMBER}>{failedSteps > 0 && failedSteps}</TableCell>
      {showWaited && (
        <TableCell className={NUMBER}>
          {waitingMs !== null && waitingMs > 0 && formatDuration(waitingMs)}
        </TableCell>
      )}
      <TableCell className={NUMBER}>{durationMs !== null && formatDuration(durationMs)}</TableCell>
      <TableCell className={cn(NUMBER, "pr-5 pl-0 text-muted-foreground")}>
        {startedAt !== null && <time dateTime={startedAt}>{formatStart(new Date(startedAt))}</time>}
      </TableCell>
    </TableRow>
  );
});

function ColumnHead({ className, children }: { className?: string; children: ReactNode }) {
  return (
    <TableHead
      scope="col"
      className={cn(
        "sticky top-0 z-20 h-[30px] bg-background px-3 font-normal text-muted-foreground text-xs",
        className,
      )}
    >
      {children}
    </TableHead>
  );
}

/** Ties a column to its colour on the run strip. */
function Swatch({ className }: { className: string }) {
  return (
    <span
      aria-hidden="true"
      className={cn("mr-1.5 inline-block size-2 rounded-[2px]", className)}
    />
  );
}
