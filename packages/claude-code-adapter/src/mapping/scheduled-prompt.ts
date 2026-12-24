import { asObject, asString, type TranscriptRecord } from "./record.ts";

/** What a record says about a scheduled prompt. */
type ScheduledPrompt =
  /** The schedule fired, and this is what it sends. */
  | { text: string }
  /** The message that the schedule sent. */
  | "message"
  /** That message, when its text was already known from the schedule. */
  | "repeated";

/**
 * Finds the prompts that a schedule sent, such as `/loop`. A record says that the schedule fired, and
 * the message follows it like any other. Newer versions name the prompt in the first one as well, and
 * then the message can be missing.
 */
export function createScheduleTracker() {
  /** The latest firing without its message, and every record that follows from it. */
  let fired: { records: Set<string>; hasText: boolean } | null = null;

  return (record: TranscriptRecord): ScheduledPrompt | null => {
    const { data, type, uuid, parentUuid } = record;
    if (type === "system" && data.subtype === "scheduled_task_fire") {
      const text = asString(data.prompt);
      fired = { records: new Set(uuid === null ? [] : [uuid]), hasText: text !== null };
      return text === null ? null : { text };
    }
    if (fired === null || uuid === null || !fired.records.has(parentUuid ?? "")) return null;
    if (type !== "user" && type !== "assistant") {
      fired.records.add(uuid);
      return null;
    }
    const { hasText } = fired;
    fired = null;
    // One with an origin came from somewhere else, such as the user.
    if (type === "assistant" || asObject(data.origin) !== null) return null;
    return hasText ? "repeated" : "message";
  };
}
