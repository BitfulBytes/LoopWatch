import type { SessionSummary } from "@loopwatch/shared/session-summary";

type RunSegment = SessionSummary["segments"][number];

const WIDTH = 1000;
/** Keeps a very short segment visible. */
const MIN_SEGMENT_WIDTH = 5;

/** From back to front, because segments can overlap. */
const LAYERS = [
  { kind: "step", y: 5, height: 4, className: "fill-step" },
  { kind: "waited", y: 1, height: 12, className: "fill-waited" },
  { kind: "failed", y: 1, height: 12, className: "fill-failed" },
] as const;

interface RunStripProps {
  segments: RunSegment[];
  durationMs: number;
}

/** The session from start to end. Hidden from screen readers, so show the same facts as text too. */
export function RunStrip({ segments, durationMs }: RunStripProps) {
  return (
    <svg
      aria-hidden="true"
      viewBox={`0 0 ${WIDTH} 14`}
      preserveAspectRatio="none"
      className="block h-3.5 w-full"
    >
      <rect y="6.5" width={WIDTH} height="1" className="fill-track" />
      {LAYERS.map(({ kind, ...shape }) =>
        segments
          .filter((segment) => segment.kind === kind)
          .map((segment) => (
            <rect
              key={`${kind}-${segment.startMs}`}
              data-kind={kind}
              {...place(segment, durationMs)}
              {...shape}
            />
          )),
      )}
    </svg>
  );
}

function place({ startMs, durationMs }: RunSegment, sessionMs: number) {
  const scale = sessionMs > 0 ? WIDTH / sessionMs : 0;
  const width = Math.max(durationMs * scale, MIN_SEGMENT_WIDTH);
  return { x: Math.min(startMs * scale, WIDTH - width), width };
}
