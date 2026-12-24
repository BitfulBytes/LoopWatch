import type { Call } from "@loopwatch/shared/calls";

export interface RunSegment {
  /** Counted from the start of the session. */
  startMs: number;
  durationMs: number;
  kind: "step" | "failed" | "waited";
}

/** Gaps smaller than the session divided by this are too narrow to see on the strip. */
const RESOLUTION = 200;

/**
 * The run strip, in time order. Segments of the same kind are joined when the gap between them is too
 * narrow to see, so there are at most about 200 of each kind however many calls there were. Kinds are
 * never joined with each other, so a failure or a wait always keeps a segment of its own.
 *
 * Segments can overlap, because calls run in parallel. Draw failures and waits on top of steps.
 */
export function buildRunStrip(
  calls: readonly Call[],
  session: { startedAt: number; endedAt: number; running: readonly Call[] },
): RunSegment[] {
  const segments = calls.flatMap((call) => segmentsOf(call, session));
  const gap = (session.endedAt - session.startedAt) / RESOLUTION;
  return (["step", "waited", "failed"] as const)
    .flatMap((kind) =>
      join(
        segments.filter((segment) => segment.kind === kind),
        gap,
      ),
    )
    .sort((a, b) => a.startMs - b.startMs);
}

/** The time spent waiting for approval, if any, and then the call itself. */
function segmentsOf(
  call: Call,
  { startedAt, endedAt, running }: { startedAt: number; endedAt: number; running: readonly Call[] },
): RunSegment[] {
  const waitMs = call.approvalWaitMs ?? 0;
  const requestedAt =
    call.requestedAt ??
    (call.resultAt === null ? null : call.resultAt - (call.durationMs ?? 0) - waitMs);
  if (requestedAt === null) return [];

  const ranAt = requestedAt + waitMs;
  // Without any of these the result was lost, so nothing says how long it ran.
  let stoppedAt = call.resultAt ?? ranAt;
  if (call.durationMs !== null) stoppedAt = ranAt + call.durationMs;
  if (running.includes(call)) stoppedAt = endedAt;

  /** Kept within the session, because a start worked out from a duration can fall before it. */
  const segment = (kind: RunSegment["kind"], from: number, to: number): RunSegment => {
    const start = Math.min(Math.max(from, startedAt), endedAt);
    const end = Math.min(Math.max(to, start), endedAt);
    return { startMs: start - startedAt, durationMs: end - start, kind };
  };
  const run = segment(call.result === "error" ? "failed" : "step", ranAt, stoppedAt);
  return waitMs > 0 ? [segment("waited", requestedAt, ranAt), run] : [run];
}

function join(segments: RunSegment[], gap: number): RunSegment[] {
  const joined: RunSegment[] = [];
  for (const segment of segments.toSorted((a, b) => a.startMs - b.startMs)) {
    const last = joined.at(-1);
    if (last && segment.startMs <= last.startMs + last.durationMs + gap) {
      const end = Math.max(last.startMs + last.durationMs, segment.startMs + segment.durationMs);
      last.durationMs = end - last.startMs;
    } else {
      joined.push({ ...segment });
    }
  }
  return joined;
}
