import { asObject, asString, messageContent, type TranscriptRecord, textBlocks } from "./record.ts";

/** A message that reached the session through a project conversation. */
export interface ProjectMessage {
  /** The same wherever the message is repeated. Null for a note, which is written once. */
  id: string | null;
  author: "user" | "agent";
  /** The agent that passed on the message wrote this itself, for this session. */
  isNote: boolean;
  text: string;
}

/** Another Claude passed this on. It holds that Claude's own note, and quotes that can be the user's. */
export function isRelay(record: TranscriptRecord): boolean {
  return asObject(holder(record)?.origin)?.subkind === "projects-relay";
}

/**
 * What was said in a relay, in the order it is written. Text outside the tags was added by the server
 * and is left out. Empty when the record is not a relay, or is written in a way we do not know.
 */
export function relayedMessages(record: TranscriptRecord): ProjectMessage[] {
  if (record.subagentId !== null || !isRelay(record)) return [];
  const from = holder(record);
  const content = record.type === "attachment" ? from?.prompt : messageContent(record);
  const text = textBlocks(content).join("\n");
  const start = text.indexOf("<relay ");
  if (start === -1) return [];

  const exactTexts = quotedTexts(from?.hearthRelayRows);
  return elements(text.slice(start), "cited|note").map(({ name, attribute, body }) => {
    const id = attribute("id");
    return {
      id,
      author: attribute("author") === "user" ? "user" : "agent",
      isNote: name === "note",
      text: exactTexts.get(id) ?? decodeEntities(withoutIndent(body)),
    };
  });
}

const WAKE = /^\s*<wake [^>]*\bcurrent-time="/;

export function isWake(text: string): boolean {
  return WAKE.test(text);
}

/** What the user wrote in the thread that the session works for. It arrives inside a `<wake>` tag. */
export function wakeMessages(text: string): ProjectMessage[] {
  if (!isWake(text)) return [];
  return elements(text, "message").flatMap(({ attribute, body }) =>
    attribute("from") === "human" && attribute("trust") === "principal"
      ? [{ id: attribute("id"), author: "user", isNote: false, text: decodeEntities(body) }]
      : [],
  );
}

/** A message sent while the agent was working is an attachment, which has these fields itself. */
function holder({ type, data }: TranscriptRecord) {
  return type === "attachment" ? asObject(data.attachment) : data;
}

/** The quotes again, as they were written. Not every relay has them. */
function quotedTexts(rows: unknown): Map<string | null, string> {
  const texts = new Map<string | null, string>();
  if (!Array.isArray(rows)) return texts;
  for (const row of rows.map(asObject)) {
    const id = asString(row?.id);
    if (id !== null && typeof row?.text === "string") texts.set(id, row.text);
  }
  return texts;
}

function elements(text: string, names: string) {
  const pattern = new RegExp(`<(${names})( [^>]*)?>([\\s\\S]*?)</\\1>`, "g");
  return [...text.matchAll(pattern)].map(([, name, attributes = "", body = ""]) => ({
    name,
    body,
    attribute: (key: string) => new RegExp(` ${key}="([^"]*)"`).exec(attributes)?.[1] ?? null,
  }));
}

/** The server puts the text on lines of its own, each indented by six spaces. */
function withoutIndent(body: string): string {
  return body.replace(/^\n|\n *$/g, "").replace(/^ {6}/gm, "");
}

const ENTITIES: Record<string, string> = {
  "&lt;": "<",
  "&gt;": ">",
  "&amp;": "&",
  "&quot;": '"',
  "&#34;": '"',
  "&#39;": "'",
};

function decodeEntities(text: string): string {
  return text.replace(/&(?:lt|gt|amp|quot|#34|#39);/g, (entity) => ENTITIES[entity] ?? entity);
}
