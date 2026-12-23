export interface Problem {
  kind: "bug" | "scope";
  location: string;
  description: string;
}

/** What the reviewer returns. `verdict.schema.json` describes the same shape to Claude. */
export interface Verdict {
  door: "one-way" | "two-way" | "unsure";
  reason: string;
  blastRadius: string;
  problems: Problem[];
}

const DOORS = ["one-way", "two-way", "unsure"];
const KINDS = ["bug", "scope"];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isProblem(value: unknown): value is Problem {
  return (
    isRecord(value) &&
    KINDS.includes(value.kind as string) &&
    typeof value.location === "string" &&
    typeof value.description === "string"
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
    typeof value.reason !== "string" ||
    typeof value.blastRadius !== "string" ||
    !Array.isArray(value.problems) ||
    !value.problems.every(isProblem)
  ) {
    return null;
  }
  return value as unknown as Verdict;
}
