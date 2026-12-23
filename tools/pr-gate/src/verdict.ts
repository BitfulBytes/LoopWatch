export interface Problem {
  kind: "bug" | "scope";
  location: string;
  description: string;
}

/**
 * What the reviewer returns. Claude Code enforces `verdict.schema.json` while the review runs and makes
 * the reviewer try again on a mismatch. The check here is a second line of defence.
 */
export interface Verdict {
  door: "one-way" | "two-way" | "unsure";
  reason: string;
  blastRadius: string;
  problems: Problem[];
}

export const DOORS = ["one-way", "two-way", "unsure"];
export const KINDS = ["bug", "scope"];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isText(value: unknown): value is string {
  return typeof value === "string" && value !== "";
}

function isProblem(value: unknown): value is Problem {
  return (
    isRecord(value) &&
    KINDS.includes(value.kind as string) &&
    isText(value.location) &&
    isText(value.description)
  );
}

/** Returns null for anything that is not a complete verdict, so a failed review never passes. */
export function parseVerdict(text: string | undefined): Verdict | null {
  let value: unknown;
  try {
    value = JSON.parse(text ?? "");
  } catch {
    return null;
  }
  if (
    !isRecord(value) ||
    !DOORS.includes(value.door as string) ||
    !isText(value.reason) ||
    !isText(value.blastRadius) ||
    !Array.isArray(value.problems) ||
    !value.problems.every(isProblem)
  ) {
    return null;
  }
  return value as unknown as Verdict;
}
