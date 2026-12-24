import type { AgentEventOf } from "./event.ts";
import { plural } from "./plural.ts";

type Prompt = AgentEventOf<"prompt.submitted">["payload"];

/** Such as "2 images, 1 document". Null when nothing was sent along. */
export function describeAttachments({ attachments = [] }: Prompt): string | null {
  const counts = new Map<string, number>();
  for (const kind of attachments) counts.set(kind, (counts.get(kind) ?? 0) + 1);
  if (counts.size === 0) return null;
  return [...counts].map(([kind, n]) => plural(n, kind)).join(", ");
}

/** Names a prompt by its text or, when it has none, by what was sent along. */
export function promptTitle(prompt: Prompt): string {
  return prompt.text.trim() === "" ? (describeAttachments(prompt) ?? prompt.text) : prompt.text;
}
