import { cn } from "cn";

const LINES_AT_EACH_END = 4;
const MAX_LINE_LENGTH = 300;

/** The start and end of an output, because either can say what went wrong. */
export function OutputExcerpt({ text }: { text: string }) {
  const lines = text.split("\n");
  const hidden = lines.length - 2 * LINES_AT_EACH_END;
  // Leaving out one line would not save any space.
  if (hidden <= 1) return <Lines lines={lines} />;
  return (
    <>
      <Lines lines={lines.slice(0, LINES_AT_EACH_END)} />
      <div className="text-xs/4.5 italic">{hidden} more lines</div>
      <Lines lines={lines.slice(-LINES_AT_EACH_END)} />
    </>
  );
}

function Lines({ lines }: { lines: string[] }) {
  return (
    <div className="whitespace-pre-wrap font-mono text-xs/4.5">
      {lines.map((line, index) => (
        <div
          // biome-ignore lint/suspicious/noArrayIndexKey: lines can repeat, and never move.
          key={index}
          className={cn("min-h-4.5", /error|fail|not exist/i.test(line) && "text-foreground")}
        >
          {line.length > MAX_LINE_LENGTH ? `${line.slice(0, MAX_LINE_LENGTH)}…` : line}
        </div>
      ))}
    </div>
  );
}
