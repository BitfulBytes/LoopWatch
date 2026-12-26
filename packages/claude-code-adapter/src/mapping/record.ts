/** One line of a transcript, which is all that mapping may use. */
export interface StoredLine {
  /** Names the transcript, usually with its path. */
  file: string;
  /** Byte offset where the line starts. */
  offset: number;
  /** The line without its line ending. It may not be valid JSON. */
  text: string;
  /** When LoopWatch read the line, as an ISO 8601 timestamp. */
  receivedAt: string;
  /** From `readFullOutput`, stored when the line was first read. */
  fullOutput?: string | null;
}

export type JsonObject = Record<string, unknown>;

/** One parsed transcript line. */
export interface TranscriptRecord {
  data: JsonObject;
  type: string | null;
  uuid: string | null;
  /** The record this one follows. Rewinding or cancelling makes two records follow the same one. */
  parentUuid: string | null;
  subagentId: string | null;
  /** A fork repeats this record from the session it came from. */
  copiedByFork: boolean;
  /** The session the most recent copied record came from, when known. */
  forkParentId: string | null;
  /** The complete output, when this record holds a cut one and the full text was found. */
  fullOutput: string | null;
}

/** The folder the session was in when this line was written. Not every line says so. */
export function workingFolder(text: string): string | null {
  if (!text.includes('"cwd"')) return null;
  try {
    return asString(asObject(JSON.parse(text))?.cwd);
  } catch {
    return null;
  }
}

export function asObject(value: unknown): JsonObject | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as JsonObject)
    : null;
}

export function asString(value: unknown): string | null {
  return typeof value === "string" && value !== "" ? value : null;
}

export function asCount(value: unknown): number | null {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : null;
}

export function asNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

/** The text blocks of a message, which is stored as plain text or as a list of blocks. */
export function textBlocks(content: unknown): string[] {
  if (typeof content === "string") return [content];
  if (!Array.isArray(content)) return [];
  return content.flatMap((item) => {
    const block = asObject(item);
    return block?.type === "text" && typeof block.text === "string" ? [block.text] : [];
  });
}

/** Content of a `user` or `assistant` record. */
export function messageContent(record: TranscriptRecord): unknown {
  return asObject(record.data.message)?.content;
}

/** The blocks of the given types in a message, such as `tool_use`, in their own order. */
export function contentBlocks(record: TranscriptRecord, ...types: string[]): JsonObject[] {
  const content = messageContent(record);
  if (!Array.isArray(content)) return [];
  return content.flatMap((item) => {
    const block = asObject(item);
    return block !== null && types.includes(asString(block.type) ?? "") ? [block] : [];
  });
}
