import { cn } from "cn";
import type { Connection } from "../session-stream.ts";

const LOOKS: Record<Connection, { label: string; dot: string }> = {
  connecting: { label: "Connecting…", dot: "bg-step" },
  connected: { label: "Connected", dot: "bg-primary" },
  reconnecting: { label: "Reconnecting…", dot: "bg-waited" },
  disconnected: { label: "Disconnected", dot: "bg-failed" },
};

/** Whether new events can arrive. It says nothing about whether the agent is still working. */
export function ConnectionStatus({ connection }: { connection: Connection }) {
  const { label, dot } = LOOKS[connection];
  return (
    <span role="status" className="flex items-center gap-2 text-muted-foreground">
      <span aria-hidden="true" className={cn("size-2 flex-none rounded-full", dot)} />
      {label}
    </span>
  );
}
