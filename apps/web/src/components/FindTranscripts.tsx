import { Check, Copy } from "lucide-react";
import { useId, useState } from "react";
import { Button } from "@/components/ui/button.tsx";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group.tsx";
import { guessOperatingSystem, type OperatingSystem } from "@/lib/operating-system.ts";

interface Help {
  /** Opens the folder. */
  command: string;
  /** How to get there in the browser's window for choosing files, which does not show hidden folders. */
  tip: string;
}

const HELP: Record<OperatingSystem, Help> = {
  macOS: {
    command: "open ~/.claude/projects",
    tip: "press Shift Command G and paste ~/.claude/projects.",
  },
  Windows: {
    command: 'explorer "$HOME\\.claude\\projects"',
    tip: "paste %USERPROFILE%\\.claude\\projects into the file name field.",
  },
  Linux: {
    command: "xdg-open ~/.claude/projects",
    tip: "press Ctrl L and paste ~/.claude/projects.",
  },
};
const SYSTEMS = Object.keys(HELP) as OperatingSystem[];

/** Says how to get to the hidden folder with transcripts. */
export function FindTranscripts() {
  const [system, setSystem] = useState(() => guessOperatingSystem());
  const { command, tip } = HELP[system];
  const headingId = useId();

  return (
    <section aria-labelledby={headingId} className="flex min-w-0 flex-col gap-2">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5">
        <h2 id={headingId} className="font-semibold">
          Find your transcripts
        </h2>
        <ToggleGroup
          aria-label="Your computer"
          spacing={0}
          className="bg-muted p-0.5"
          value={[system]}
          onValueChange={([chosen]) => {
            // Nothing is chosen after a click on the one that was.
            const next = SYSTEMS.find((name) => name === chosen);
            if (next) setSystem(next);
          }}
        >
          {SYSTEMS.map((name) => (
            <ToggleGroupItem
              key={name}
              value={name}
              className="h-6 rounded-md! border border-transparent text-muted-foreground text-xs aria-pressed:border-track aria-pressed:bg-background aria-pressed:text-foreground max-lg:h-10"
            >
              {name}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      </div>
      <p className="text-pretty text-muted-foreground">
        Claude Code saves every session in a hidden folder. Run this in a terminal to open it, then
        drag files from there.
      </p>
      <div className="flex items-center justify-between gap-2 rounded-lg border py-0.75 pr-0.75 pl-3">
        <code className="wrap-anywhere text-xs">{command}</code>
        {/* A new one for each command, so that it does not say that another was copied. */}
        <CopyButton key={command} text={command} />
      </div>
      <p className="wrap-anywhere text-pretty text-muted-foreground text-xs">
        Each folder is a project, and each file in it is one session. With Choose files, {tip}
      </p>
    </section>
  );
}

function CopyButton({ text }: { text: string }) {
  const [label, setLabel] = useState("Copy");

  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setLabel("Copied");
    } catch {
      // The browser does not allow it. The text can still be selected.
      setLabel("Could not copy");
    }
  }

  return (
    <Button variant="ghost" size="sm" className="max-lg:h-11" onClick={copy}>
      {label === "Copied" ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
      <span aria-live="polite">{label}</span>
    </Button>
  );
}
