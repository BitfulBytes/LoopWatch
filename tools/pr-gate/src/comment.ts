import type { Decision } from "./decision.ts";

export const COMMENT_MARKER = "<!-- loopwatch-pr-gate -->";

/** Reviewer text is untrusted: keep it on one line, short, and unable to mention people or hide HTML. */
function clean(text: string): string {
  const line = text.replace(/\s+/g, " ").trim().slice(0, 600);
  return line.replaceAll("<", "&lt;").replaceAll("@", "@\u200b");
}

function outcome({ door, ready }: Decision, merging: boolean): string {
  if (!merging) return "Trial mode: this is only a label. Merging is still up to you.";
  if (!ready) return "Will not merge until a new push fixes the problems below.";
  return door === "one-way"
    ? "Waiting for approval. Approving merges this commit once CI passes."
    : "Merges by itself once CI passes.";
}

export function renderComment(decision: Decision, sha: string, merging: boolean): string {
  const { door, reasons, problems, blastRadius } = decision;
  const lines = [
    COMMENT_MARKER,
    `### ${door === "one-way" ? "🚪 One-way door" : "🔄 Two-way door"}`,
    "",
    outcome(decision, merging),
    "",
    ...reasons.map((reason) => `- ${clean(reason)}`),
  ];
  if (blastRadius) lines.push("", `**Blast radius:** ${clean(blastRadius)}`);
  if (problems.length > 0) {
    lines.push("", "**Problems found**", "");
    for (const { kind, location, description } of problems.slice(0, 20)) {
      lines.push(`- **${kind}** in ${clean(location)}: ${clean(description)}`);
    }
    if (problems.length > 20) lines.push(`- and ${problems.length - 20} more`);
  }
  lines.push(
    "",
    `_Reviewed commit ${sha.slice(0, 7)}. How this works: \`tools/pr-gate/README.md\`._`,
  );
  return lines.join("\n");
}
