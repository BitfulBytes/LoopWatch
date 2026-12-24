import { cn } from "cn";
import { LongText } from "./LongText.tsx";

const LINES_AT_EACH_END = 4;

/** The start and end of an output, because either can say what went wrong. The rest can be opened. */
export function OutputExcerpt({ text }: { text: string }) {
  const lines = text.split("\n");
  return (
    <LongText
      lines={LINES_AT_EACH_END}
      excerpt={{
        // Not all lines, because an output can have thousands.
        start: <Lines lines={lines.slice(0, 2 * LINES_AT_EACH_END + 2)} />,
        end: <Lines lines={lines.slice(-LINES_AT_EACH_END)} />,
        endLines: LINES_AT_EACH_END,
      }}
    >
      <Lines lines={lines} />
    </LongText>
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
          {line}
        </div>
      ))}
    </div>
  );
}
