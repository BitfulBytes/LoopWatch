import type { CreateEventMapper } from "./event-mapper.ts";
import { isInterruptionMarker } from "./interruption-marker.ts";
import { type ProjectMessage, relayedMessages, wakeMessages } from "./project-message.ts";
import { asObject, messageContent, type TranscriptRecord, textBlocks } from "./record.ts";

/**
 * What Claude Code or an editor puts before what the user wrote, in a block of its own or in the same
 * text. Without a closing tag, the whole text counts as added.
 */
const ADDED_TEXT = /^(\s*<(system-reminder|ide_opened_file|ide_selection)>[\s\S]*?(<\/\2>\s*|$))+/;

/**
 * Whole messages that are not prompts. A command that Claude Code handles itself, such as `/clear`,
 * starts with its name. One that is sent to the model starts with `<command-message>`.
 */
const NOT_A_PROMPT =
  /^\s*<(task-notification|command-name|local-command-(caveat|stdout|stderr)|bash-(stdout|stderr))>/;

/** What the user submitted, or null when the record is not a prompt. */
export function promptText(record: TranscriptRecord): string | null {
  // A subagent's prompt is written by the agent that launched it, and is in that tool call.
  if (record.subagentId !== null) return null;

  if (record.type === "attachment") return queuedPromptText(record);
  if (record.type !== "user" || !isFromUser(record.data)) return null;
  if (record.data.isMeta === true || record.data.isCompactSummary === true) return null;
  if (isInterruptionMarker(record)) return null;
  return userText(messageContent(record));
}

/** A prompt sent while the agent was working is an attachment, not a message. */
function queuedPromptText(record: TranscriptRecord): string | null {
  const attachment = asObject(record.data.attachment);
  if (attachment?.type !== "queued_command" || attachment.isMeta === true) return null;
  if (attachment.commandMode !== undefined && attachment.commandMode !== "prompt") return null;
  return isFromUser(attachment) ? userText(attachment.prompt) : null;
}

function isFromUser(data: { origin?: unknown }): boolean {
  const kind = asObject(data.origin)?.kind;
  return kind === undefined || kind === "human";
}

function userText(content: unknown): string | null {
  const isMessage =
    typeof content === "string" ||
    (Array.isArray(content) && content.some((block) => asObject(block)?.type !== "tool_result"));
  if (!isMessage) return null;

  const text = textBlocks(content)
    .map((block) => block.replace(ADDED_TEXT, ""))
    .filter((block) => block !== "")
    .join("\n");
  return NOT_A_PROMPT.test(text) ? null : asTyped(text);
}

/** Commands are stored as tags. This gives back `/name arguments` or `!shell command`. */
function asTyped(text: string): string {
  const shell = /^<bash-input>([\s\S]*)<\/bash-input>\s*$/.exec(text);
  if (shell) return `!${shell[1]}`;
  if (!text.startsWith("<command-message>")) return text;
  const name = /<command-name>(.*?)<\/command-name>/.exec(text)?.[1];
  if (!name) return text;
  const args = /<command-args>([\s\S]*)<\/command-args>/.exec(text)?.[1];
  return args ? `${name} ${args}` : name;
}

/** The kinds of files sent with a prompt, in order. Their content stays in the raw line. */
function promptAttachments(record: TranscriptRecord): ("image" | "document")[] {
  const queued = asObject(record.data.attachment);
  const content = record.type === "attachment" ? queued?.prompt : messageContent(record);
  if (!Array.isArray(content)) return [];
  return content.flatMap((block) => {
    const type = asObject(block)?.type;
    return type === "image" || type === "document" ? [type] : [];
  });
}

/**
 * What was said to the agent. A session that works for a project thread also gets messages through the
 * project conversation. Those repeat earlier ones, so each is only used the first time.
 */
export const createPromptMapper: CreateEventMapper = () => {
  const seen = new Set<string>();
  const isNew = ({ id }: ProjectMessage) => {
    if (id === null) return true;
    if (seen.has(id)) return false;
    seen.add(id);
    return true;
  };

  return (record) => {
    const relayed = relayedMessages(record).filter(isNew);
    if (relayed.length > 0) {
      return relayed.map(({ author, text }) => ({
        type: "message.relayed",
        actor: author === "user" ? "user" : "assistant",
        payload: { text },
      }));
    }

    const text = promptText(record);
    if (text === null) return [];
    const fromThread = wakeMessages(text);
    const texts = fromThread.length === 0 ? [text] : fromThread.filter(isNew).map((m) => m.text);
    const attachments = promptAttachments(record);
    return texts.map((text) => ({
      type: "prompt.submitted",
      actor: "user",
      payload: attachments.length === 0 ? { text } : { text, attachments },
    }));
  };
};
