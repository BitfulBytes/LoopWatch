import { cn } from "cn";
import { useId } from "react";
import { Link } from "wouter";
import { TimelinePreview } from "@/components/timeline/TimelinePreview.tsx";
import { Badge } from "@/components/ui/badge.tsx";
import { buttonVariants } from "@/components/ui/button.tsx";
import { exampleSession } from "../example-session.ts";
import { EXAMPLE_ROUTE } from "../routes.ts";
import { ChooseFilesButton } from "./ChooseFilesButton.tsx";
import { FindTranscripts } from "./FindTranscripts.tsx";
import { PageFrame } from "./Page.tsx";

const SOURCE_CODE = "https://github.com/BitfulBytes/LoopWatch";

/** The first thing people see: what LoopWatch does, where to put their files, and an example. */
export function LandingPage() {
  return (
    <PageFrame
      // The same as in `index.html`, which links to the site show.
      documentTitle="LoopWatch: see what Claude Code did, step by step"
      actions={
        <a href={SOURCE_CODE} className={buttonVariants({ variant: "ghost", size: "sm" })}>
          Source code
        </a>
      }
    >
      <div className="flex flex-col lg:h-full lg:flex-row">
        <div className="flex flex-none flex-col gap-6 border-b px-5 py-6 lg:w-108 lg:overflow-auto lg:border-r lg:border-b-0 lg:px-8 lg:pt-10 lg:pb-8">
          <div className="flex flex-col gap-2.5">
            <h1 className="text-balance font-semibold text-[28px]/8.5 tracking-[-0.01em]">
              See what Claude&nbsp;Code did, step by step
            </h1>
            <p className="text-pretty text-base/5.25">
              LoopWatch turns a session’s transcript into a timeline of every message, command and
              file change. You see what failed, and when Claude waited for you.
            </p>
          </div>
          <OpenFiles />
          <FindTranscripts />
        </div>
        <Example />
      </div>
    </PageFrame>
  );
}

/** Files can be dropped anywhere on the page, but this is where people look for it. */
function OpenFiles() {
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-col items-center gap-3 rounded-lg border border-step border-dashed bg-muted px-5 py-7 text-center">
        <p className="text-base/5">
          <strong className="font-semibold">Drop your transcripts here</strong>
          <br />
          One or several <code className="text-sm">.jsonl</code> files
        </p>
        <ChooseFilesButton size="lg" className="px-3.5 text-base max-lg:h-11">
          Choose files
        </ChooseFilesButton>
      </div>
      <p className="text-pretty text-muted-foreground">
        Your files stay in this browser. Nothing is uploaded, and a refresh clears them.
      </p>
    </div>
  );
}

/** The start of the example's timeline. All of it is one link to the example. */
function Example() {
  const { title, events } = exampleSession();
  const headingId = useId();
  return (
    <section
      aria-labelledby={headingId}
      className="group relative flex max-h-190 min-w-0 flex-1 flex-col overflow-hidden max-lg:flex-none lg:max-h-none"
    >
      <div className="flex min-h-12 flex-none items-center gap-2 px-5 py-1.5">
        <Badge variant="secondary">Example</Badge>
        <h2 id={headingId} className="min-w-0 flex-1 truncate font-medium">
          {title}
        </h2>
        <Link
          href={EXAMPLE_ROUTE}
          aria-label={`View the example: ${title}`}
          className={cn(
            buttonVariants({ variant: "outline", size: "sm" }),
            // Covers the whole section, so that a click anywhere opens the example. A button moves when it
            // is pressed, and then would only cover itself.
            "after:absolute after:inset-0 after:z-10 active:not-aria-[haspopup]:translate-none group-hover:bg-muted",
          )}
        >
          View the example
        </Link>
      </div>
      <TimelinePreview events={events} />
    </section>
  );
}
