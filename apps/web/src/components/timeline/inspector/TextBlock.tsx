import { cn } from "cn";

interface TextBlockProps {
  title: string;
  /** Shown in full, and always as text. Null when it was not recorded. */
  text: string | null;
  /** For text that people wrote, instead of code or output. */
  prose?: boolean;
}

/** A long text scrolls inside its block, so what comes after it stays easy to reach. */
export function TextBlock({ title, text, prose = false }: TextBlockProps) {
  return (
    <section>
      <h3 className="wrap-anywhere mb-1.5 font-semibold">{title}</h3>
      {text ? (
        <pre
          className={cn(
            "wrap-anywhere max-h-96 overflow-auto whitespace-pre-wrap rounded-md bg-muted px-3 py-2",
            prose ? "font-sans" : "font-mono text-xs/4.5",
          )}
        >
          {text}
        </pre>
      ) : (
        <p className="text-muted-foreground">{text === null ? "Not recorded" : "Empty"}</p>
      )}
    </section>
  );
}
