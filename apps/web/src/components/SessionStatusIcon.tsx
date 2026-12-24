import { cn } from "cn";
import type { ReactNode } from "react";
import type { SessionSummary } from "../use-session-list.ts";

/** An active session shows as active whatever its outcome is so far, because that can still change. */
export function SessionStatusIcon({ status, outcome }: Pick<SessionSummary, "status" | "outcome">) {
  if (status === "active") {
    return (
      <Icon
        label="Active"
        className="animate-spin [animation-duration:2.4s] motion-reduce:animate-none"
      >
        <circle cx="7" cy="7" r="5.5" className="stroke-primary/25" strokeWidth="2" />
        <path
          d="M7 1.5a5.5 5.5 0 0 1 5.5 5.5"
          className="stroke-primary"
          strokeWidth="2"
          strokeLinecap="round"
        />
      </Icon>
    );
  }
  if (outcome === "failed") {
    return (
      <Icon label="Failed">
        <circle cx="7" cy="7" r="6.5" className="fill-destructive" />
        <path
          d="M4.9 4.9l4.2 4.2M9.1 4.9L4.9 9.1"
          className="stroke-background"
          strokeWidth="1.7"
          strokeLinecap="round"
        />
      </Icon>
    );
  }
  if (outcome === "interrupted") {
    return (
      <Icon label="Interrupted">
        <circle cx="7" cy="7" r="6.5" className="fill-muted-foreground" />
        <rect x="4.7" y="4.7" width="4.6" height="4.6" rx=".8" className="fill-background" />
      </Icon>
    );
  }
  return (
    <Icon label="Outcome unknown">
      <UnknownCircle strokeWidth={1.6} />
    </Icon>
  );
}

/** A dashed circle in a 14 by 14 view box. */
export function UnknownCircle({ strokeWidth }: { strokeWidth: number }) {
  return (
    <circle
      cx="7"
      cy="7"
      r="5.5"
      className="stroke-step"
      strokeWidth={strokeWidth}
      strokeDasharray="2.2 2.12"
    />
  );
}

interface IconProps {
  label: string;
  className?: string;
  children: ReactNode;
}

function Icon({ label, className, children }: IconProps) {
  return (
    <svg
      role="img"
      aria-label={label}
      viewBox="0 0 14 14"
      fill="none"
      className={cn("size-3.5 flex-none", className)}
    >
      <title>{label}</title>
      {children}
    </svg>
  );
}
