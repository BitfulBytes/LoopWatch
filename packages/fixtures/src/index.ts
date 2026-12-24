import type { AgentEvent } from "@loopwatch/shared";
import { cleanRun } from "./sessions/clean-run.ts";
import { compactedSession } from "./sessions/compacted-session.ts";
import { forkedSession } from "./sessions/forked-session.ts";
import { hooksAndRetries } from "./sessions/hooks-and-retries.ts";
import { interruptedSession } from "./sessions/interrupted-session.ts";
import { legitimateRetry } from "./sessions/legitimate-retry.ts";
import { longPause } from "./sessions/long-pause.ts";
import { longText } from "./sessions/long-text.ts";
import { parallelCalls } from "./sessions/parallel-calls.ts";
import { partialCapture } from "./sessions/partial-capture.ts";
import { relayedRequest } from "./sessions/relayed-request.ts";
import { repeatedFailingCommand } from "./sessions/repeated-failing-command.ts";
import { repeatedToolCall } from "./sessions/repeated-tool-call.ts";
import { runningSession } from "./sessions/running-session.ts";
import { sharedRequest } from "./sessions/shared-request.ts";

/**
 * Invented sessions, by session ID. Events are in the order LoopWatch received them. What each one
 * shows is described in its file.
 */
export const fixtures = {
  "clean-run": cleanRun,
  "repeated-failing-command": repeatedFailingCommand,
  "repeated-tool-call": repeatedToolCall,
  "long-pause": longPause,
  "interrupted-session": interruptedSession,
  "partial-capture": partialCapture,
  "legitimate-retry": legitimateRetry,
  "parallel-calls": parallelCalls,
  "forked-session": forkedSession,
  "compacted-session": compactedSession,
  "hooks-and-retries": hooksAndRetries,
  "relayed-request": relayedRequest,
  "shared-request": sharedRequest,
  "running-session": runningSession,
  "long-text": longText,
} satisfies Record<string, readonly AgentEvent[]>;

export type FixtureName = keyof typeof fixtures;
