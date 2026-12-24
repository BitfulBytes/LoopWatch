import type { RowType } from "./row-type.ts";

/** A group of row types that share a colour, and a lane in the overview. */
export interface Activity {
  name: string;
  /** Class names for a filled shape and for an icon. Written out, so that Tailwind finds them. */
  fill: string;
  icon: string;
}

const PROMPTS: Activity = { name: "Prompts", fill: "bg-prompt", icon: "text-prompt" };
const MESSAGES: Activity = { name: "Messages", fill: "bg-message", icon: "text-message" };
const TOOLS: Activity = { name: "Tools", fill: "bg-tool", icon: "text-tool" };
const COMMANDS: Activity = { name: "Commands", fill: "bg-command", icon: "text-command" };
const FILES: Activity = { name: "Files", fill: "bg-file", icon: "text-file" };
const TESTS: Activity = { name: "Tests", fill: "bg-test", icon: "text-test" };
const OTHER: Activity = { name: "Other", fill: "bg-step", icon: "text-muted-foreground" };

/** In the order of the lanes. */
export const ACTIVITIES: readonly Activity[] = [
  PROMPTS,
  MESSAGES,
  TOOLS,
  COMMANDS,
  FILES,
  TESTS,
  OTHER,
];

const BY_TYPE: Partial<Record<RowType, Activity>> = {
  Prompt: PROMPTS,
  Relayed: PROMPTS,
  Message: MESSAGES,
  Tool: TOOLS,
  Command: COMMANDS,
  File: FILES,
  Test: TESTS,
};

export function activityOf(type: RowType): Activity {
  return BY_TYPE[type] ?? OTHER;
}
