import type { SessionSummary } from "@loopwatch/shared/session-summary";
import { cn } from "cn";
import {
  CircleCheck,
  FileDiff,
  type LucideIcon,
  MessageSquare,
  SquareTerminal,
} from "lucide-react";
import type { ReactNode } from "react";

type Outcome = SessionSummary["outcome"];

const LABELS: Record<Outcome, string> = {
  interrupted: "Interrupted",
  failed: "Failed",
  working: "Working now",
  ready: "Active, nothing running",
  incomplete: "Incomplete",
  tested: "Tests ran last without a failure",
  changed: "Changed files",
  "ran-commands": "Ran commands",
  answered: "Answered",
};

/** Each outcome has its own shape, so that none is known by its colour alone. */
export function SessionStatusIcon({ outcome }: Pick<SessionSummary, "outcome">) {
  const label = LABELS[outcome];
  switch (outcome) {
    case "working":
      return (
        <Icon
          label={label}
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
    case "ready":
      return (
        <Icon label={label}>
          <circle cx="7" cy="7" r="5.7" className="stroke-primary" strokeWidth="1.6" />
          <circle cx="7" cy="7" r="2.4" className="fill-primary" />
        </Icon>
      );
    case "failed":
      return (
        <Icon label={label}>
          <circle cx="7" cy="7" r="6.5" className="fill-destructive" />
          <path
            d="M4.9 4.9l4.2 4.2M9.1 4.9L4.9 9.1"
            className="stroke-background"
            strokeWidth="1.7"
            strokeLinecap="round"
          />
        </Icon>
      );
    case "interrupted":
      return (
        <Icon label={label}>
          <circle cx="7" cy="7" r="6.5" className="fill-muted-foreground" />
          <rect x="4.7" y="4.7" width="4.6" height="4.6" rx=".8" className="fill-background" />
        </Icon>
      );
    case "incomplete":
      return (
        <Icon label={label}>
          <DashedCircle strokeWidth={1.6} />
        </Icon>
      );
    case "tested":
      return <LineIcon icon={CircleCheck} label={label} className="text-tested" />;
    case "changed":
      return <LineIcon icon={FileDiff} label={label} />;
    case "ran-commands":
      return <LineIcon icon={SquareTerminal} label={label} className="text-muted-foreground" />;
    case "answered":
      return <LineIcon icon={MessageSquare} label={label} className="text-muted-foreground" />;
  }
}

/** A dashed circle in a 14 by 14 view box. */
export function DashedCircle({ strokeWidth }: { strokeWidth: number }) {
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

interface LineIconProps {
  icon: LucideIcon;
  label: string;
  className?: string;
}

function LineIcon({ icon: Shape, label, className }: LineIconProps) {
  return (
    <Shape
      role="img"
      aria-label={label}
      strokeWidth={2.4}
      className={cn("size-3.5 flex-none", className)}
    >
      <title>{label}</title>
    </Shape>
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
