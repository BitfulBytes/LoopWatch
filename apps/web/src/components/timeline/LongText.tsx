import { type ReactNode, useLayoutEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { Button } from "@/components/ui/button.tsx";
import { animate } from "@/lib/animate.ts";

interface LongTextProps {
  /** The whole text. */
  children: ReactNode;
  /** How many lines stay visible while it is closed. */
  lines: number;
  /** For a text whose last lines matter too. */
  excerpt?: {
    /** Shown instead of the whole text while it is closed. Needs `lines + endLines + 2` lines. */
    start: ReactNode;
    end: ReactNode;
    endLines: number;
  };
}

/**
 * Shortens a text that takes up too many lines on the screen, with a button to open it. It goes by
 * height, because one line of text can fill the screen as well.
 */
export function LongText({ children, lines, excerpt }: LongTextProps) {
  const frame = useRef<HTMLDivElement>(null);
  const clipped = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const [isLong, setIsLong] = useState(false);
  const [isOpen, setIsOpen] = useState(false);
  const isClosed = isLong && !isOpen;
  // The button takes a line itself, so hiding only one would not save any space.
  const mostLines = lines + (excerpt?.endLines ?? 0) + 1;

  useLayoutEffect(() => {
    const element = content.current;
    if (!element) return;
    const measure = () => {
      const lineHeight = Number.parseFloat(getComputedStyle(element).lineHeight);
      setIsLong(element.offsetHeight > mostLines * lineHeight);
    };
    // Before the first paint, so that nothing is seen shrinking.
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [mostLines]);

  function toggle() {
    const heightBefore = frame.current?.offsetHeight ?? 0;
    flushSync(() => setIsOpen(!isOpen));
    // Closing a text that is taller than the screen would leave the reader far below it.
    if (isOpen) frame.current?.scrollIntoView({ block: "nearest" });
    growFrom(heightBefore);
  }

  /** The page already has its final layout, so this only delays what is seen, not what can be done. */
  function growFrom(frameHeight: number) {
    if (!frame.current || !clipped.current) return;
    const to = clipped.current.offsetHeight;
    // The button and the end of an excerpt are outside the part that grows.
    const from = frameHeight - (frame.current.offsetHeight - to);
    // Past the edge of the screen nothing is seen growing, and a long text would only rush by.
    const [start, end] = [from, to].map((height) => `${Math.min(height, window.innerHeight)}px`);
    animate(clipped.current, [
      { height: start, maxHeight: "none", overflow: "clip" },
      { height: end, maxHeight: "none", overflow: "clip" },
    ]);
  }

  return (
    <div ref={frame} className="scroll-my-4">
      <div
        ref={clipped}
        className={isClosed ? "overflow-clip" : undefined}
        style={isClosed ? { maxHeight: `${lines}lh` } : undefined}
      >
        <div ref={content}>{excerpt && !isOpen ? excerpt.start : children}</div>
      </div>
      {isLong && (
        // Above the link that covers the row.
        <Button variant="link" size="xs" className="relative z-1 px-0" onClick={toggle}>
          {isOpen ? "Show less" : "Show more"}
        </Button>
      )}
      {isClosed && excerpt && (
        <div
          className="flex flex-col justify-end overflow-clip *:flex-none"
          style={{ maxHeight: `${excerpt.endLines}lh` }}
        >
          {excerpt.end}
        </div>
      )}
    </div>
  );
}
