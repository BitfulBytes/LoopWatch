import { matchRules } from "./rules.ts";
import type { Problem, Verdict } from "./verdict.ts";

export interface Decision {
  door: "one-way" | "two-way";
  /** False while the review has open findings. Nothing merges and nobody is asked to approve then. */
  ready: boolean;
  reasons: string[];
  problems: Problem[];
  blastRadius: string | null;
}

interface Input {
  /** Every changed path, including the old path of a renamed file. Null when the list is incomplete. */
  paths: string[] | null;
  body: string;
  /** Null when the review failed, was skipped or returned something unusable. */
  verdict: Verdict | null;
}

/** A pull request is a two-way door only when the file rules, the author and the reviewer all agree. */
export function decide({ paths, body, verdict }: Input): Decision {
  const reasons = paths ? matchRules(paths) : ["Too many changed files to check them all"];
  if (/\*\*Door:\*\*\s*one-way/i.test(body)) {
    reasons.push("The author marked it as one-way");
  }
  if (!verdict) {
    reasons.push("The review did not finish, so nothing vouches for this change");
  } else if (verdict.door === "one-way") {
    reasons.push(verdict.reason);
  } else if (verdict.door === "unsure") {
    reasons.push(`The reviewer was not sure: ${verdict.reason}`);
  }

  const door = reasons.length > 0 ? "one-way" : "two-way";
  const problems = verdict?.problems ?? [];
  if (door === "two-way" && verdict) reasons.push(verdict.reason);
  return {
    door,
    ready: problems.length === 0,
    reasons,
    problems,
    blastRadius: verdict?.blastRadius ?? null,
  };
}
